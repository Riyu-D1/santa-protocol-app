import type { InboundJob, MessagingStore, OutboxJob, ScheduledTask } from "../store";

function clone<T>(value: T): T {
  return structuredClone(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : "unknown";
}

export class MemoryMessagingStore implements MessagingStore {
  readonly webhookEvents = new Map<string, { eventId: string; messageId?: string; type: string; status?: string; attempts?: number; lastError?: string }>();
  readonly inboundJobs = new Map<string, InboundJob>();
  readonly outboxJobs = new Map<string, OutboxJob>();
  readonly scheduledTasks = new Map<string, ScheduledTask>();
  readonly windows = new Map<string, number>();
  readonly optedOut = new Set<string>();
  readonly outboundLog: Array<{ job: OutboxJob; providerMessageId: string }> = [];
  readonly gameGroupRefs = new Map<string, string>();

  async claimWebhookEvent(input: { eventId: string; messageId?: string; type: string }) {
    if (this.webhookEvents.has(input.eventId)) return "duplicate" as const;
    if (input.messageId && [...this.webhookEvents.values()].some((event) => event.messageId === input.messageId)) return "duplicate" as const;
    this.webhookEvents.set(input.eventId, { ...input });
    return "claimed" as const;
  }

  async markWebhookEventProcessed(eventId: string) {
    const event = this.webhookEvents.get(eventId);
    if (event) event.status = "processed";
  }

  async markWebhookEventFailed(eventId: string, error: string) {
    const event = this.webhookEvents.get(eventId);
    if (event) {
      event.status = "failed";
      event.attempts = (event.attempts ?? 0) + 1;
      event.lastError = error;
    }
  }

  async insertInboundJob(job: InboundJob) {
    if (this.inboundJobs.has(job.id) || [...this.inboundJobs.values()].some((candidate) => candidate.dedupeKey === job.dedupeKey)) {
      return "duplicate" as const;
    }
    this.inboundJobs.set(job.id, clone(job));
    return "inserted" as const;
  }

  async findInboundJobByDedupeKey(dedupeKey: string) {
    const job = [...this.inboundJobs.values()].find((candidate) => candidate.dedupeKey === dedupeKey);
    return job ? clone(job) : null;
  }

  async listDueInboundJobs(now: Date, limit: number) {
    return [...this.inboundJobs.values()]
      .filter((job) => job.status === "queued" && job.runAt <= now.toISOString())
      .sort((a, b) => a.runAt.localeCompare(b.runAt))
      .slice(0, limit)
      .map(clone);
  }

  async recoverStuckInboundJobs(cutoff: Date, now: Date, limit: number) {
    let recovered = 0;
    for (const job of this.inboundJobs.values()) {
      if (recovered >= limit) break;
      if (job.status !== "processing" || job.updatedAt >= cutoff.toISOString()) continue;
      job.attempts += 1;
      job.status = job.attempts >= 8 ? "dead" : "queued";
      job.runAt = now.toISOString();
      job.lastError = "runner_crashed_or_stale_claim";
      job.updatedAt = now.toISOString();
      recovered += 1;
    }
    return recovered;
  }

  async claimInboundJob(id: string, now = new Date()) {
    const job = this.inboundJobs.get(id);
    if (!job || job.status !== "queued" || job.runAt > now.toISOString()) return null;
    job.status = "processing";
    job.updatedAt = new Date().toISOString();
    return clone(job);
  }

  async completeInboundJob(id: string) {
    const job = this.inboundJobs.get(id);
    if (job) {
      job.status = "processed";
      job.updatedAt = new Date().toISOString();
    }
  }

  async failInboundJob(id: string, error: string, nextRunAt: Date | null) {
    const job = this.inboundJobs.get(id);
    if (!job) return;
    job.attempts += 1;
    job.status = nextRunAt ? "queued" : "dead";
    job.runAt = nextRunAt?.toISOString() ?? job.runAt;
    job.lastError = error;
    job.updatedAt = new Date().toISOString();
  }

  async insertOutbox(job: OutboxJob) {
    if (this.outboxJobs.has(job.id) || [...this.outboxJobs.values()].some((candidate) => candidate.idempotencyKey === job.idempotencyKey)) {
      return "duplicate" as const;
    }
    this.outboxJobs.set(job.id, clone(job));
    return "inserted" as const;
  }

  async listDueOutbox(now: Date, limit: number) {
    return [...this.outboxJobs.values()]
      .filter((job) => job.status === "queued" && job.nextAttemptAt <= now.toISOString())
      .sort((a, b) => a.nextAttemptAt.localeCompare(b.nextAttemptAt))
      .slice(0, limit)
      .map(clone);
  }

  async recoverStuckOutbox(cutoff: Date, now: Date, limit: number) {
    let recovered = 0;
    for (const job of this.outboxJobs.values()) {
      if (recovered >= limit) break;
      if (job.status !== "sending" || job.updatedAt >= cutoff.toISOString()) continue;
      job.attempts += 1;
      job.status = job.attempts >= 8 ? "dead" : "queued";
      job.nextAttemptAt = now.toISOString();
      job.lastError = "runner_crashed_or_stale_claim";
      job.updatedAt = now.toISOString();
      recovered += 1;
    }
    return recovered;
  }

  async claimOutbox(id: string, now = new Date()) {
    const job = this.outboxJobs.get(id);
    if (!job || job.status !== "queued" || job.nextAttemptAt > now.toISOString()) return null;
    job.status = "sending";
    job.updatedAt = new Date().toISOString();
    return clone(job);
  }

  async markOutboxSent(id: string, providerMessageId: string) {
    void providerMessageId;
    const job = this.outboxJobs.get(id);
    if (!job) return;
    job.status = "sent";
    job.updatedAt = new Date().toISOString();
  }

  async retryOutbox(id: string, error: string, nextAttemptAt: Date | null, incrementAttempt: boolean) {
    const job = this.outboxJobs.get(id);
    if (!job) return;
    if (incrementAttempt) job.attempts += 1;
    job.status = nextAttemptAt ? "queued" : "dead";
    job.nextAttemptAt = nextAttemptAt?.toISOString() ?? job.nextAttemptAt;
    job.lastError = error;
    job.updatedAt = new Date().toISOString();
  }

  async suppressOutbox(id: string, reason: string) {
    const job = this.outboxJobs.get(id);
    if (!job) return;
    job.status = "suppressed";
    job.lastError = reason;
    job.updatedAt = new Date().toISOString();
  }

  async insertScheduledTask(task: ScheduledTask) {
    if (this.scheduledTasks.has(task.id) || [...this.scheduledTasks.values()].some((candidate) => candidate.dedupeKey === task.dedupeKey)) {
      return "duplicate" as const;
    }
    this.scheduledTasks.set(task.id, clone(task));
    return "inserted" as const;
  }

  async listDueScheduledTasks(now: Date, limit: number) {
    return [...this.scheduledTasks.values()]
      .filter((task) => task.status === "queued" && task.runAt <= now.toISOString())
      .sort((a, b) => a.runAt.localeCompare(b.runAt))
      .slice(0, limit)
      .map(clone);
  }

  async recoverStuckScheduledTasks(cutoff: Date, now: Date, limit: number) {
    let recovered = 0;
    for (const task of this.scheduledTasks.values()) {
      if (recovered >= limit) break;
      if (task.status !== "processing" || task.updatedAt >= cutoff.toISOString()) continue;
      task.attempts += 1;
      task.status = task.attempts >= 8 ? "dead" : "queued";
      task.runAt = now.toISOString();
      task.lastError = "runner_crashed_or_stale_claim";
      task.updatedAt = now.toISOString();
      recovered += 1;
    }
    return recovered;
  }

  async claimScheduledTask(id: string, now = new Date()) {
    const task = this.scheduledTasks.get(id);
    if (!task || task.status !== "queued" || task.runAt > now.toISOString()) return null;
    task.status = "processing";
    task.updatedAt = new Date().toISOString();
    return clone(task);
  }

  async completeScheduledTask(id: string) {
    const task = this.scheduledTasks.get(id);
    if (task) {
      task.status = "processed";
      task.updatedAt = new Date().toISOString();
    }
  }

  async failScheduledTask(id: string, error: string, nextRunAt: Date | null) {
    const task = this.scheduledTasks.get(id);
    if (!task) return;
    task.attempts += 1;
    task.status = nextRunAt ? "queued" : "dead";
    task.runAt = nextRunAt?.toISOString() ?? task.runAt;
    task.lastError = error;
    task.updatedAt = new Date().toISOString();
  }

  async readWindow(key: string, windowStart: Date) {
    return this.windows.get(`${key}@${windowStart.toISOString()}`) ?? 0;
  }

  async incrementWindow(key: string, windowStart: Date, limit?: number) {
    const compositeKey = `${key}@${windowStart.toISOString()}`;
    const current = this.windows.get(compositeKey) ?? 0;
    if (limit !== undefined && current >= limit) return current + 1;
    const count = current + 1;
    this.windows.set(compositeKey, count);
    return count;
  }

  async isOptedOut(handle: string) {
    return this.optedOut.has(handle);
  }

  async setGameGroupRef(gameId: string, groupRef: string) {
    this.gameGroupRefs.set(gameId, groupRef);
  }

  async logOutbound(job: OutboxJob, providerMessageId: string) {
    this.outboundLog.push({ job: clone(job), providerMessageId });
  }

  seedInboundJob(job: InboundJob): void {
    this.inboundJobs.set(job.id, clone(job));
  }

  seedOutboxJob(job: OutboxJob): void {
    this.outboxJobs.set(job.id, clone(job));
  }

  seedScheduledTask(task: ScheduledTask): void {
    this.scheduledTasks.set(task.id, clone(task));
  }
}

export function memoryStoreError(error: unknown): string {
  return errorMessage(error);
}
