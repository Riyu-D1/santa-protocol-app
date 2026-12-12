import { createLinqClient, LinqApiError, type LinqClient, type LinqMessageContent } from "../client";
import { assignments, games, guardianEvents, messages, outbox, players, wishes, type DatabaseClient } from "../../db";
import type {
  AgentName,
  GuardianInput,
  GuardianResult,
  OutboundIntent,
  OutboxMessage,
  OutboundPart,
  OutboundSendResult,
  Player
} from "../../types";
import { checkOutbound, type GuardianContext } from "../../guardian";
import { hashText, redactText } from "../privacy";
import { filterSuppressed, isSuppressed } from "../../trust";

export { sendSystemText, type SystemTextDependencies, type SystemTextMessage } from "./system";

const maxSendsPerMinute = 30;
const sendWindowMs = 60_000;
const defaultRateLimitBackoffMs = 60_000;
const maxInlineQueueWaitMs = 10_000;

export interface OutboundDependencies {
  db?: DatabaseClient;
  linq?: Pick<LinqClient, "sendMessage">;
  guardian?: (input: GuardianInput, context: GuardianContext) => GuardianResult;
  now?: () => Date;
  flush?: boolean;
  sleep?: (milliseconds: number) => Promise<void>;
}

interface OutboxPayload {
  parts: OutboundPart[];
  effect?: OutboundIntent["effect"];
  experience?: OutboundIntent["experience"];
  agent: AgentName;
}

function textFromParts(parts: OutboundPart[]): string {
  return parts
    .filter((part) => part.type === "text" && typeof part.value === "string")
    .map((part) => part.value)
    .join("\n");
}

function messageKind(payload: OutboxPayload): "text" | "media" | "poll" | "card" | "effect" {
  if (payload.experience) return "card";
  if (payload.effect) return "effect";
  if (payload.parts.some((part) => part.type === "media")) return "media";
  return "text";
}

async function resolveChat(
  gameId: string,
  chatId: string,
  db?: DatabaseClient
): Promise<{ chatKind: "group" | "dm"; recipients: Player[] }> {
  const game = await games.getById(gameId, db);
  if (!game) throw new Error(`Game not found: ${gameId}`);
  const gamePlayers = await players.listByGame(gameId, db);

  if (game.group_chat_id === chatId) {
    return { chatKind: "group", recipients: gamePlayers.filter((player) => player.state !== "LEFT") };
  }

  const recipient = gamePlayers.find((player) => player.dm_chat_id === chatId);
  return { chatKind: "dm", recipients: recipient ? [recipient] : [] };
}

async function guardianContextFor(gameId: string, db?: DatabaseClient): Promise<GuardianContext> {
  const [game, gamePlayers, gameAssignments, wishRows] = await Promise.all([
    games.getById(gameId, db),
    players.listByGame(gameId, db),
    assignments.listByGame(gameId, db),
    wishes.listByGame(gameId, db)
  ]);
  const entries = gamePlayers.map((player) => [player.id, player] as const);
  return {
    names: Object.fromEntries(entries.map(([id, player]) => [id, player.display_name])),
    nicknames: Object.fromEntries(
      entries.map(([id, player]) => [id, player.display_name.split(/\s+/).filter(Boolean)])
    ),
    handles: Object.fromEntries(entries.map(([id, player]) => [id, player.handle])),
    assignments: gameAssignments.map((assignment) => ({ giver_id: assignment.giver_id, receiver_id: assignment.receiver_id })),
    gameId,
    gameState: game?.state,
    wishes: wishRows.map((wish) => ({
      playerId: wish.player_id,
      details: [...wish.likes, ...wish.dislikes, ...(wish.notes ? [wish.notes] : [])]
    }))
  };
}

async function recordGuardianEvent(
  intent: OutboundIntent,
  verdict: GuardianResult,
  text: string,
  db?: DatabaseClient
): Promise<void> {
  await guardianEvents.create(
    {
      game_id: intent.gameId,
      intended_chat_id: intent.chatId,
      intended_text_hash: hashText(text),
      intended_text_redacted: redactText(text),
      rule_id: verdict.ruleId,
      verdict: verdict.verdict === "allow" ? "allowed" : verdict.verdict === "rewrite" ? "rewritten" : "blocked",
      reason: verdict.reason
    },
    db
  );
}

async function recordBlockedMessage(intent: OutboundIntent, text: string, db?: DatabaseClient): Promise<void> {
  await messages.create(
    {
      game_id: intent.gameId,
      chat_id: intent.chatId,
      direction: "out",
      kind: "text",
      body_redacted: redactText(text),
      agent: intent.agent,
      guardian_verdict: "blocked"
    },
    db
  );
}

async function latestOutboxNotBefore(db?: DatabaseClient): Promise<Date | null> {
  const client = db ?? (await import("../../db/client")).getDatabaseClient();
  const rows = await client.selectMany("outbox", {
    filters: [{ column: "status", operator: "eq", value: "queued" }],
    orderBy: { column: "not_before", ascending: false },
    limit: 1
  });
  if (rows.length === 0) return null;
  const value = (rows[0] as { not_before?: unknown }).not_before;
  return typeof value === "string" ? new Date(value) : null;
}

async function sendWindow(db: DatabaseClient | undefined, now: Date): Promise<{ count: number; nextAt: Date }> {
  const client = db ?? (await import("../../db/client")).getDatabaseClient();
  const since = new Date(now.getTime() - sendWindowMs).toISOString();
  const rows = await client.selectMany("messages", {
    filters: [
      { column: "direction", operator: "eq", value: "out" },
      { column: "created_at", operator: "gte", value: since }
    ],
    orderBy: { column: "created_at", ascending: true },
    limit: maxSendsPerMinute
  });
  if (rows.length < maxSendsPerMinute) return { count: rows.length, nextAt: now };
  const earliestValue = (rows[0] as { created_at?: unknown }).created_at;
  const earliest = typeof earliestValue === "string" ? new Date(earliestValue).getTime() : now.getTime();
  return { count: rows.length, nextAt: new Date(Math.max(now.getTime(), earliest + sendWindowMs)) };
}

async function nextSendNotBefore(db: DatabaseClient | undefined, now: Date): Promise<string> {
  const [latestQueued, window] = await Promise.all([latestOutboxNotBefore(db), sendWindow(db, now)]);
  const timestamp = Math.max(
    now.getTime(),
    latestQueued ? latestQueued.getTime() + 1 : 0,
    window.count >= maxSendsPerMinute ? window.nextAt.getTime() : 0
  );
  return new Date(timestamp).toISOString();
}

function defaultSleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function replaceTextInParts(parts: OutboundPart[], safeText: string): OutboundPart[] {
  let replaced = false;
  return parts.map((part) => {
    if (!replaced && part.type === "text") {
      replaced = true;
      return { ...part, value: safeText };
    }
    return part;
  });
}

function validateContentShape(intent: OutboundIntent): void {
  const soloTypes = new Set(["link", "app_clip", "imessage_app"]);
  if (intent.parts.some((part) => soloTypes.has(part.type)) && intent.parts.length !== 1) {
    throw new Error("Linq link, app_clip and imessage_app parts must be the only part in a message");
  }
  if (intent.experience && intent.parts.length > 0) {
    throw new Error("Linq experience cards cannot also carry message parts");
  }
}

export async function send(intent: OutboundIntent, deps: OutboundDependencies = {}): Promise<OutboundSendResult> {
  validateContentShape(intent);
  const db = deps.db;
  const now = deps.now?.() ?? new Date();
  const guardian = deps.guardian ?? checkOutbound;
  const originalText = textFromParts(intent.parts);
  const [{ chatKind, recipients: rawRecipients }, context] = await Promise.all([
    resolveChat(intent.gameId, intent.chatId, db),
    guardianContextFor(intent.gameId, db)
  ]);

  // Trust enforcement: never message a suppressed (opted-out) number in a DM.
  // Group delivery is provider-side fanout, so group enforcement relies on the
  // sender being marked LEFT on opt-out; DM enforcement is exact.
  const recipients = await filterSuppressed(rawRecipients, db);
  if (chatKind === "dm" && rawRecipients.length === 1 && recipients.length === 0) {
    const suppressionVerdict: GuardianResult = {
      verdict: "block",
      ruleId: "T1",
      reason: "Recipient is on the suppression list (opted out)"
    };
    await recordGuardianEvent(intent, suppressionVerdict, originalText, db);
    await recordBlockedMessage(intent, originalText, db);
    return { status: "blocked" };
  }

  let verdict: GuardianResult;
  if (recipients.length === 0 || (chatKind === "dm" && recipients.length !== 1)) {
    verdict = { verdict: "block", ruleId: "G7", reason: "Guardian recipient context is incomplete; fail closed" };
  } else {
    try {
      verdict = guardian(
        {
          gameId: intent.gameId,
          chatId: intent.chatId,
          chatKind,
          recipientPlayerIds: recipients.map((player) => player.id),
          text: originalText,
          attachments: intent.parts.filter((part) => part.type !== "text"),
          agent: intent.agent
        },
        context
      );
    } catch {
      verdict = { verdict: "block", ruleId: "G7", reason: "Guardian unavailable; fail closed" };
    }
  }

  await recordGuardianEvent(intent, verdict, originalText, db);

  if (verdict.verdict === "block") {
    await recordBlockedMessage(intent, originalText, db);
    return { status: "blocked" };
  }

  const parts = verdict.verdict === "rewrite" && verdict.safeText ? replaceTextInParts(intent.parts, verdict.safeText) : intent.parts;
  const payload: OutboxPayload = {
    parts,
    effect: intent.effect,
    experience: intent.experience,
    agent: intent.agent
  };
  const notBefore = await nextSendNotBefore(db, now);

  const queued = await outbox.enqueue(
    {
      game_id: intent.gameId,
      chat_id: intent.chatId,
      payload_json: payload as unknown as Record<string, unknown>,
      not_before: notBefore,
      idempotency_key: intent.idempotencyKey
    },
    db
  );

  if (queued.outcome === "duplicate") {
    return { status: queued.message.status === "sent" ? "sent" : "queued" };
  }

  const dueAt = new Date(notBefore).getTime();
  const waitMs = dueAt - now.getTime();
  if (deps.flush === false || waitMs > maxInlineQueueWaitMs) return { status: "queued" };
  if (waitMs > 0) await (deps.sleep ?? defaultSleep)(waitMs);

  const flushed = await flushOutbox({ db, linq: deps.linq, now: () => new Date(dueAt), limit: 1 });
  const row = await outbox.getById(queued.message.id, db);
  const sentResult = flushed.results.find((result) => result.outboxId === queued.message.id);
  return { status: row?.status === "sent" ? "sent" : "queued", messageId: sentResult?.messageId };
}

function payloadFromOutbox(row: OutboxMessage): OutboxPayload {
  const payload = row.payload_json as Partial<OutboxPayload>;
  return {
    parts: Array.isArray(payload.parts) ? payload.parts : [],
    effect: payload.effect,
    experience: payload.experience,
    agent: payload.agent ?? "system"
  };
}

async function rescheduleRemaining(
  rows: OutboxMessage[],
  startAt: Date,
  db?: DatabaseClient,
  incrementFirstAttempt = false
): Promise<void> {
  for (const [index, row] of rows.entries()) {
    await outbox.update(
      row.id,
      {
        ...(incrementFirstAttempt && index === 0 ? { attempts: row.attempts + 1 } : {}),
        not_before: new Date(startAt.getTime() + index).toISOString(),
        status: "queued"
      },
      db
    );
  }
}

export async function flushOutbox(options: {
  db?: DatabaseClient;
  linq?: Pick<LinqClient, "sendMessage">;
  now?: () => Date;
  limit?: number;
}): Promise<{ sent: number; failed: number; rateLimited: boolean; results: Array<{ outboxId: string; messageId: string }> }> {
  const db = options.db;
  const linq = options.linq ?? createLinqClient();
  const now = options.now?.() ?? new Date();
  const due = await outbox.listDue(now, options.limit ?? 30, db);
  let sent = 0;
  let failed = 0;
  let rateLimited = false;
  const results: Array<{ outboxId: string; messageId: string }> = [];

  for (const [rowIndex, row] of due.entries()) {
    if (rateLimited) break;
    const window = await sendWindow(db, now);
    if (window.count >= maxSendsPerMinute) {
      await rescheduleRemaining(due.slice(rowIndex), window.nextAt, db);
      rateLimited = true;
      break;
    }
    // Delivery-time suppression check: a player who opted out after the
    // message was queued must not receive it. DM rows only — group rows are
    // provider-side fanout and protected by the player being LEFT.
    const recipient = (await players.listByGame(row.game_id, db)).find(
      (candidate) => candidate.dm_chat_id === row.chat_id
    );
    if (recipient && (await isSuppressed(recipient.handle, db))) {
      await outbox.markFailed(row.id, db);
      failed += 1;
      continue;
    }

    const payload = payloadFromOutbox(row);
    const content: LinqMessageContent = {
      ...(payload.experience ? {} : { parts: payload.parts }),
      effect: payload.effect,
      experience: payload.experience,
      idempotency_key: row.idempotency_key
    };

    let result: { messageId: string };
    try {
      result = await linq.sendMessage(row.chat_id, content);
    } catch (error) {
      if (error instanceof LinqApiError && (error.status === 429 || error.status >= 500)) {
        const backoff = error.retryAfterMs ?? Math.min(defaultRateLimitBackoffMs, 1000 * 2 ** Math.min(row.attempts, 6));
        await rescheduleRemaining(due.slice(rowIndex), new Date(now.getTime() + backoff), db, true);
        rateLimited = error.status === 429;
      } else {
        await outbox.markFailed(row.id, db);
        failed += 1;
      }
      continue;
    }

    let marked: unknown;
    try {
      marked = await outbox.markSent(row.id, db);
    } catch {
      marked = null;
    }
    if (!marked) continue;

    try {
      await messages.create(
        {
          game_id: row.game_id,
          chat_id: row.chat_id,
          direction: "out",
          linq_message_id: result.messageId || null,
          kind: messageKind(payload),
          body_redacted: redactText(textFromParts(payload.parts) || `[${messageKind(payload)}]`),
          agent: payload.agent,
          guardian_verdict: "allowed"
        },
        db
      );
    } catch {
      console.error("[w1] outbound message log write failed");
    }
    sent += 1;
    results.push({ outboxId: row.id, messageId: result.messageId });
  }

  return { sent, failed, rateLimited, results };
}
