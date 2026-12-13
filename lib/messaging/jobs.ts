import { randomUUID } from "node:crypto";
import { redactText } from "../linq/privacy";
import { flushOutbox } from "./outbox";
import type { InboundJob, MessagingStore, ScheduledTask } from "./store";
import type { InboundEvent, MessagingProvider, MessagingProviderName } from "./types";

export type InboundProcessor = (event: InboundEvent, job: InboundJob) => Promise<void>;
export type ScheduledTaskHandler = (task: ScheduledTask) => Promise<void>;

function errorText(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${redactText(error.message)}`.slice(0, 500) : "unknown";
}

function backoffMs(attempts: number): number {
  return Math.min(15 * 60_000, 2 ** Math.max(0, attempts) * 1000);
}

export async function legacyLinqInboundProcessor(event: InboundEvent): Promise<void> {
  if (event.provider === "linq" && event.rawPayload) {
    const legacy = await import("../linq/processor");
    await legacy.processWebhookPayload(event.rawPayload);
    return;
  }
  throw new Error("WS-C integration missing: no conversation-engine inbound processor is registered for this provider");
}


export function createScheduledTaskHandler(handlers: Record<string, ScheduledTaskHandler>): ScheduledTaskHandler {
  return async (task) => {
    const handler = handlers[task.kind];
    if (!handler) throw new Error(`No scheduled task handler registered for ${task.kind}`);
    await handler(task);
  };
}

export interface RunMessagingJobsOptions {
  store: MessagingStore;
  provider: MessagingProvider;
  providers?: Partial<Record<MessagingProviderName, MessagingProvider>>;
  processInbound?: InboundProcessor;
  handleScheduledTask?: ScheduledTaskHandler;
  now?: () => Date;
  batchSize?: number;
  deadlineMs?: number;
  staleClaimMs?: number;
}

export interface MessagingJobCounts {
  inboundRecovered: number;
  inboundClaimed: number;
  inboundProcessed: number;
  inboundRetried: number;
  inboundDead: number;
  outboxRecovered: number;
  outboxClaimed: number;
  outboxSent: number;
  outboxRetried: number;
  outboxDead: number;
  outboxSuppressed: number;
  tasksRecovered: number;
  tasksClaimed: number;
  tasksProcessed: number;
  tasksRetried: number;
  tasksDead: number;
}

export async function runMessagingJobs(options: RunMessagingJobsOptions): Promise<MessagingJobCounts> {
  const now = options.now?.() ?? new Date();
  const deadline = Date.now() + (options.deadlineMs ?? 45_000);
  const batchSize = options.batchSize ?? 10;
  const processInbound = options.processInbound ?? legacyLinqInboundProcessor;
  const counts: MessagingJobCounts = {
    inboundRecovered: 0,
    inboundClaimed: 0,
    inboundProcessed: 0,
    inboundRetried: 0,
    inboundDead: 0,
    outboxRecovered: 0,
    outboxClaimed: 0,
    outboxSent: 0,
    outboxRetried: 0,
    outboxDead: 0,
    outboxSuppressed: 0,
    tasksRecovered: 0,
    tasksClaimed: 0,
    tasksProcessed: 0,
    tasksRetried: 0,
    tasksDead: 0
  };

  const staleCutoff = new Date(now.getTime() - (options.staleClaimMs ?? 2 * 60_000));
  counts.inboundRecovered = await options.store.recoverStuckInboundJobs(staleCutoff, now, batchSize);
  counts.outboxRecovered = await options.store.recoverStuckOutbox(staleCutoff, now, batchSize);
  counts.tasksRecovered = await options.store.recoverStuckScheduledTasks(staleCutoff, now, batchSize);

  const dueInbound = await options.store.listDueInboundJobs(now, batchSize);
  for (const due of dueInbound) {
    if (Date.now() >= deadline) break;
    const job = await options.store.claimInboundJob(due.id, now);
    if (!job) continue;
    counts.inboundClaimed += 1;
    try {
      await processInbound(job.event, job);
      await options.store.completeInboundJob(job.id);
      await options.store.markWebhookEventProcessed(job.providerEventId);
      counts.inboundProcessed += 1;
    } catch (error) {
      const attempts = job.attempts + 1;
      const dead = attempts >= 8;
      await options.store.failInboundJob(job.id, errorText(error), dead ? null : new Date(now.getTime() + backoffMs(attempts)));
      if (dead) {
        await options.store.markWebhookEventFailed(job.providerEventId, errorText(error));
        counts.inboundDead += 1;
      } else counts.inboundRetried += 1;
    }
  }

  if (Date.now() < deadline) {
    const providers = { ...(options.providers ?? {}), default: options.provider };
    const outbox = await flushOutbox({
      store: options.store,
      providers,
      now: options.now,
      limit: batchSize,
      deadlineMs: Math.max(0, deadline - Date.now())
    });
    counts.outboxClaimed = outbox.claimed;
    counts.outboxSent = outbox.sent;
    counts.outboxRetried = outbox.retried;
    counts.outboxDead = outbox.dead;
    counts.outboxSuppressed = outbox.suppressed;
  }

  if (options.handleScheduledTask && Date.now() < deadline) {
    const tasks = await options.store.listDueScheduledTasks(now, batchSize);
    for (const due of tasks) {
      if (Date.now() >= deadline) break;
      const task = await options.store.claimScheduledTask(due.id, now);
      if (!task) continue;
      counts.tasksClaimed += 1;
      try {
        await options.handleScheduledTask(task);
        await options.store.completeScheduledTask(task.id);
        counts.tasksProcessed += 1;
      } catch (error) {
        const attempts = task.attempts + 1;
        const dead = attempts >= 8;
        await options.store.failScheduledTask(task.id, errorText(error), dead ? null : new Date(now.getTime() + backoffMs(attempts)));
        if (dead) counts.tasksDead += 1;
        else counts.tasksRetried += 1;
      }
    }
  }

  return counts;
}

export function inboundJobForEvent(event: InboundEvent, index = 0, now = new Date()): InboundJob {
  return {
    id: randomUUID(),
    provider: event.provider,
    providerEventId: event.providerEventId,
    event,
    status: "queued",
    attempts: 0,
    runAt: now.toISOString(),
    dedupeKey: `${event.provider}:${event.providerMessageId ?? `${event.providerEventId}:${index}`}`,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString()
  };
}
