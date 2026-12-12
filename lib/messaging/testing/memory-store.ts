import type { InboundJob, MessagingStore, OutboxJob, ScheduledTask } from "../store";

function clone<T>(value: T): T {
  return structuredClone(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : "unknown";
}

export class MemoryMessagingStore implements MessagingStore {
  readonly webhookEvents = new Map<string, { eventId: string; messageId?: string; type: string }>();
  readonly inboundJobs = new Map<string, InboundJob>();
  readonly outboxJobs = new Map<string, OutboxJob>();
  readonly scheduledTasks = new Map<string, ScheduledTask>();
  readonly windows = new Map<string, number>();
  readonly optedOut = new Set<string>();
  readonly outboundLog: Array<{ job: OutboxJob; providerMessageId: string }> = [];

  async claimWebhookEvent(input: { eventId: string; messageId?: string; type: string }) {
    if (this.webhookEvents.has(input.eventId)) return "duplicate" as const;
    if (input.messageId && [...this.webhookEvents.values()].some((event) => event.messageId === input.messageId)) return "duplicate" as const;
    this.webhookEvents.set(input.eventId, { ...input });
    return "claimed" as const;
  }

  async insertInboundJob(job: InboundJob) {
    if (this.inboundJobs.has(job.id) || [...this.inboundJobs.values()].some((candidate) => candidate.dedupeKey === job.dedupeKey)) {
      return "duplicate" as const;
    }
    this.inboundJobs.set(job.id, clone(job));
    return "inserted" as const;
  }

  async listDueInboundJobs(now: Date, limit: number) {
    return [...this.inboundJobs.values()]
      .filter((job) => job.status === "queued" && job.runAt <= now.toISOString())
      .sort((a, b) => a.runAt.localeCompare(b.runAt))
      .slice(0, limit)
      .map(clone);
  }

  async claimInboundJob(id: string) {
    const job = this.inboundJobs.get(id);
    if (!job || job.status !== "queued") return null;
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

  async claimOutbox(id: string) {
    const job = this.outboxJobs.get(id);
    if (!job || job.status !== "queued") return null;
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

  async listDueScheduledTasks(now: Date, limit: number) {
    return [...this.scheduledTasks.values()]
      .filter((task) => task.status === "queued" && task.runAt <= now.toISOString())
      .sort((a, b) => a.runAt.localeCompare(b.runAt))
      .slice(0, limit)
      .map(clone);
  }

  async claimScheduledTask(id: string) {
    const task = this.scheduledTasks.get(id);
    if (!task || task.status !== "queued") return null;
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

  async incrementWindow(key: string) {
    const count = (this.windows.get(key) ?? 0) + 1;
    this.windows.set(key, count);
    return count;
  }

  async isOptedOut(handle: string) {
    return this.optedOut.has(handle);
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
