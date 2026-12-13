import { createHash, randomUUID } from "node:crypto";
import { redactText } from "../linq/privacy";
import type { AgentName } from "../types";
import type { MessengerGuardian } from "./guardian";
import type { MessagingStore, OutboxJob } from "./store";
import { normaliseHandle, type MessagingProvider, type MessagingProviderName } from "./types";

export interface EnqueueTextInput {
  gameId?: string;
  to: string;
  /** Canonical recipient handle when `to` is a provider chat reference. */
  recipientHandle?: string;
  recipientPlayerId?: string;
  text: string;
  idempotencyKey: string;
  provider: MessagingProviderName;
  notBefore?: Date;
  replyingToRecipient?: boolean;
  agent?: AgentName;
  guardian?: MessengerGuardian;
}

export interface BroadcastInput {
  gameId?: string;
  groupRef?: string;
  recipients: Array<{ handle: string; playerId?: string }>;
  text: string;
  idempotencyKey: string;
  excludeHandles?: string[];
  replyingToRecipient?: boolean;
  agent?: AgentName;
  guardian?: MessengerGuardian;
}

const maxAttempts = 8;

function nowIso(date: Date): string {
  return date.toISOString();
}

export function createOutboxJob(input: EnqueueTextInput, now = new Date()): OutboxJob {
  return {
    id: randomUUID(),
    gameId: input.gameId,
    targetType: "direct",
    destination: normaliseHandle(input.to),
    recipientHandle: input.recipientHandle
      ? normaliseHandle(input.recipientHandle)
      : normaliseHandle(input.to).includes("@") || normaliseHandle(input.to).startsWith("+")
        ? normaliseHandle(input.to)
        : undefined,
    text: input.text,
    provider: input.provider,
    idempotencyKey: input.idempotencyKey,
    status: "queued",
    attempts: 0,
    nextAttemptAt: (input.notBefore ?? now).toISOString(),
    replyingToRecipient: input.replyingToRecipient ?? false,
    createdAt: nowIso(now),
    updatedAt: nowIso(now)
  };
}

export type EnqueueTextResult = "inserted" | "duplicate" | "blocked";

export async function enqueueText(store: MessagingStore, input: EnqueueTextInput, now = new Date()): Promise<EnqueueTextResult> {
  let text = input.text;
  if (input.guardian) {
    const decision = await input.guardian({
      gameId: input.gameId,
      targetType: "direct",
      destination: normaliseHandle(input.to),
      text: input.text,
      recipientHandles: [input.recipientHandle ?? input.to],
      recipientPlayerIds: input.recipientPlayerId ? [input.recipientPlayerId] : undefined,
      agent: input.agent
    });
    if (decision.verdict === "blocked") return "blocked";
    text = decision.text;
  }
  return store.insertOutbox(createOutboxJob({ ...input, text }, now));
}

export async function dm(store: MessagingStore, input: EnqueueTextInput, now = new Date()) {
  return enqueueText(store, input, now);
}

export async function broadcast(
  store: MessagingStore,
  provider: MessagingProvider,
  input: BroadcastInput,
  now = new Date()
): Promise<EnqueueTextResult[]> {
  const excluded = new Set((input.excludeHandles ?? []).map(normaliseHandle));
  const recipients = input.recipients.filter((recipient) => !excluded.has(normaliseHandle(recipient.handle)));
  if (input.groupRef && provider.capabilities.groups) {
    let text = input.text;
    if (input.guardian) {
      const decision = await input.guardian({
        gameId: input.gameId,
        targetType: "group",
        destination: input.groupRef,
        text: input.text,
        recipientHandles: recipients.map((recipient) => recipient.handle),
        recipientPlayerIds: recipients.flatMap((recipient) => recipient.playerId ? [recipient.playerId] : []),
        agent: input.agent
      });
      if (decision.verdict === "blocked") return ["blocked"];
      text = decision.text;
    }
    return [await store.insertOutbox({
      ...createOutboxJob({
        gameId: input.gameId,
        to: input.groupRef,
        text,
        idempotencyKey: input.idempotencyKey,
        provider: provider.name,
        replyingToRecipient: input.replyingToRecipient
      }, now),
      targetType: "group",
      destination: input.groupRef,
      recipientHandle: undefined
    })];
  }

  return Promise.all(recipients.map((recipient, index) => enqueueText(store, {
    gameId: input.gameId,
    to: recipient.handle,
    text: input.text,
    idempotencyKey: `${input.idempotencyKey}:fanout:${index}`,
    provider: provider.name,
    replyingToRecipient: input.replyingToRecipient,
    agent: input.agent,
    recipientPlayerId: recipient.playerId,
    guardian: input.guardian
  }, now)));
}


function looksLikeRecipientHandle(value: string): boolean {
  return value.includes("@") || value.startsWith("+");
}

function recipientKey(handle: string): string {
  return createHash("sha256").update(normaliseHandle(handle)).digest("hex").slice(0, 24);
}

function errorText(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${redactText(error.message)}`.slice(0, 500);
  return "unknown";
}

function retryAfterMs(error: unknown): number | undefined {
  return typeof error === "object" && error !== null && "retryAfterMs" in error && typeof (error as { retryAfterMs?: unknown }).retryAfterMs === "number"
    ? (error as { retryAfterMs: number }).retryAfterMs
    : undefined;
}

function backoffMs(attempts: number): number {
  return Math.min(15 * 60_000, 2 ** Math.max(0, attempts) * 1000);
}

async function reserveRate(store: MessagingStore, job: OutboxJob, provider: MessagingProvider, now: Date): Promise<number> {
  const epoch = now.getTime();
  const minuteStart = Math.floor(epoch / 60_000) * 60_000;
  const hourStart = Math.floor(epoch / 3_600_000) * 3_600_000;
  const dayStart = Date.parse(now.toISOString().slice(0, 10));
  const checks: Array<{ key: string; start: number; limit: number; resetAt: number }> = [
    { key: `provider:minute:${provider.name}`, start: minuteStart, limit: provider.capabilities.perMinuteLimit, resetAt: minuteStart + 60_000 },
    { key: `provider:day:${provider.name}`, start: dayStart, limit: provider.capabilities.perDayLimit, resetAt: dayStart + 86_400_000 }
  ];

  let recipientTwoSecond:
    | { key: string; start: number; limit: number; resetAt: number }
    | undefined;
  if (job.targetType === "direct") {
    const recipient = recipientKey(job.recipientHandle ?? job.destination);
    const twoSecondStart = Math.floor(epoch / 2_000) * 2_000;
    recipientTwoSecond = {
      key: `recipient:2s:${recipient}`,
      start: twoSecondStart,
      limit: 1,
      // The exact send time inside a fixed bucket is unknown. Once a bucket
      // is used, conservatively skip the next bucket so sends are always at
      // least two seconds apart, even across bucket boundaries and runners.
      resetAt: twoSecondStart + 4_000
    };
    if (!job.replyingToRecipient) {
      checks.push({ key: `recipient:hour:${recipient}`, start: hourStart, limit: 20, resetAt: hourStart + 3_600_000 });
    }

    const previousTwoSecondCount = await store.readWindow(recipientTwoSecond.key, new Date(twoSecondStart - 2_000));
    if (previousTwoSecondCount > 0 && epoch < twoSecondStart + 2_000) {
      return twoSecondStart + 2_000;
    }
  }
  if (recipientTwoSecond) checks.push(recipientTwoSecond);

  let retryAt = 0;
  for (const check of checks) {
    if (check.limit <= 0) continue;
    const existing = await store.readWindow(check.key, new Date(check.start));
    if (existing >= check.limit) retryAt = Math.max(retryAt, check.resetAt);
  }
  if (retryAt) return retryAt;

  for (const check of checks) {
    if (check.limit <= 0) continue;
    const count = await store.incrementWindow(check.key, new Date(check.start), check.limit);
    if (count > check.limit) retryAt = Math.max(retryAt, check.resetAt);
  }
  return retryAt;
}

export interface FlushOutboxOptions {
  store: MessagingStore;
  providers?: Partial<Record<MessagingProviderName, MessagingProvider>> & { default: MessagingProvider };
  now?: () => Date;
  limit?: number;
  deadlineMs?: number;
}

export async function flushOutbox(options: FlushOutboxOptions): Promise<{ sent: number; retried: number; dead: number; suppressed: number; claimed: number }> {
  const store = options.store;
  const now = options.now?.() ?? new Date();
  const deadline = Date.now() + (options.deadlineMs ?? 45_000);
  const due = await store.listDueOutbox(now, options.limit ?? 25);
  const counts = { sent: 0, retried: 0, dead: 0, suppressed: 0, claimed: 0 };

  for (const dueJob of due) {
    if (Date.now() >= deadline) break;
    const job = await store.claimOutbox(dueJob.id, now);
    if (!job) continue;
    counts.claimed += 1;
    try {
      const providers = options.providers;
      const provider = providers?.[job.provider] ?? providers?.default;
      if (!provider) throw new Error(`No messaging provider registered for ${job.provider}`);
      const recipient = job.recipientHandle ?? (looksLikeRecipientHandle(job.destination) ? job.destination : undefined);

      if (job.targetType === "direct" && !recipient) {
        await store.suppressOutbox(job.id, "recipient_handle_missing");
        counts.suppressed += 1;
        continue;
      }

      if (job.targetType === "direct" && recipient && await store.isOptedOut(recipient)) {
        await store.suppressOutbox(job.id, "recipient_opted_out");
        counts.suppressed += 1;
        continue;
      }

      const retryAt = await reserveRate(store, job, provider, now);
      if (retryAt > now.getTime()) {
        await store.retryOutbox(job.id, "rate_limited", new Date(retryAt), false);
        counts.retried += 1;
        continue;
      }

      const result = job.targetType === "group"
        ? await provider.sendToGroup?.(job.destination, job.text, job.idempotencyKey)
        : await provider.sendText(job.destination, job.text, job.idempotencyKey);
      if (!result) throw new Error(`${provider.name} does not support group sends`);
      await store.markOutboxSent(job.id, result.providerMessageId);
      await store.logOutbound?.(job, result.providerMessageId);
      counts.sent += 1;
    } catch (error) {
      const attempts = job.attempts + 1;
      const delay = retryAfterMs(error) ?? backoffMs(attempts);
      const dead = attempts >= maxAttempts;
      await store.retryOutbox(job.id, errorText(error), dead ? null : new Date(now.getTime() + delay), true);
      if (dead) counts.dead += 1;
      else counts.retried += 1;
    }
  }
  return counts;
}
