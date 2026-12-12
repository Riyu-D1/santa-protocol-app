import { randomUUID, createHash } from "node:crypto";
import type { DatabaseClient, DbFilter } from "../db/client";
import { redactText } from "../linq/privacy";
import { hashPhone } from "../trust/phone-crypto";
import type { InboundEvent, MessagingProviderName } from "./types";

export type OutboxStatus = "queued" | "sending" | "sent" | "failed" | "dead" | "suppressed";

export interface OutboxJob {
  id: string;
  gameId?: string;
  targetType: "direct" | "group";
  destination: string;
  recipientHandle?: string;
  text: string;
  provider: MessagingProviderName;
  idempotencyKey: string;
  status: OutboxStatus;
  attempts: number;
  nextAttemptAt: string;
  replyingToRecipient: boolean;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export type InboundJobStatus = "queued" | "processing" | "processed" | "failed" | "dead";

export interface InboundJob {
  id: string;
  provider: MessagingProviderName;
  providerEventId: string;
  event: InboundEvent;
  status: InboundJobStatus;
  attempts: number;
  runAt: string;
  dedupeKey: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduledTask {
  id: string;
  gameId?: string;
  kind: string;
  runAt: string;
  status: "queued" | "processing" | "processed" | "failed" | "dead";
  dedupeKey: string;
  payload: Record<string, unknown>;
  attempts: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MessagingStore {
  claimWebhookEvent(input: { eventId: string; messageId?: string; type: string }): Promise<"claimed" | "duplicate">;
  insertInboundJob(job: InboundJob): Promise<"inserted" | "duplicate">;
  listDueInboundJobs(now: Date, limit: number): Promise<InboundJob[]>;
  claimInboundJob(id: string, now: Date): Promise<InboundJob | null>;
  completeInboundJob(id: string): Promise<void>;
  failInboundJob(id: string, error: string, nextRunAt: Date | null): Promise<void>;

  insertOutbox(job: OutboxJob): Promise<"inserted" | "duplicate">;
  listDueOutbox(now: Date, limit: number): Promise<OutboxJob[]>;
  claimOutbox(id: string, now: Date): Promise<OutboxJob | null>;
  markOutboxSent(id: string, providerMessageId: string): Promise<void>;
  retryOutbox(id: string, error: string, nextAttemptAt: Date | null, incrementAttempt: boolean): Promise<void>;
  suppressOutbox(id: string, reason: string): Promise<void>;

  listDueScheduledTasks(now: Date, limit: number): Promise<ScheduledTask[]>;
  claimScheduledTask(id: string, now: Date): Promise<ScheduledTask | null>;
  completeScheduledTask(id: string): Promise<void>;
  failScheduledTask(id: string, error: string, nextRunAt: Date | null): Promise<void>;

  incrementWindow(key: string, windowStart: Date): Promise<number>;
  isOptedOut(handle: string): Promise<boolean>;
  logOutbound?(job: OutboxJob, providerMessageId: string): Promise<void>;
}

export interface ConditionalDatabaseClient extends DatabaseClient {
  updateWhere?(table: string, patch: object, filters: DbFilter[]): Promise<number>;
}

function requiredUpdateWhere(db: ConditionalDatabaseClient) {
  if (!db.updateWhere) {
    throw new Error("WS-A integration missing: DatabaseClient.updateWhere(table, patch, filters) is required for atomic messaging claims");
  }
  return db.updateWhere.bind(db);
}

function iso(row: unknown, key: string): string {
  return String((row as Record<string, unknown>)[key]);
}

function mapOutbox(row: unknown): OutboxJob {
  const r = row as Record<string, unknown>;
  return {
    id: String(r.id),
    gameId: typeof r.game_id === "string" ? r.game_id : undefined,
    targetType: r.target_type === "group" ? "group" : "direct",
    destination: String(r.destination ?? r.chat_id ?? ""),
    recipientHandle: typeof r.recipient_handle === "string" ? r.recipient_handle : undefined,
    text: String(r.text ?? ""),
    provider: String(r.provider ?? "console") as MessagingProviderName,
    idempotencyKey: String(r.idempotency_key),
    status: String(r.status) as OutboxStatus,
    attempts: Number(r.attempts ?? 0),
    nextAttemptAt: iso(r, "next_attempt_at") || iso(r, "not_before"),
    replyingToRecipient: r.replying_to_recipient === true,
    lastError: typeof r.last_error === "string" ? r.last_error : undefined,
    createdAt: iso(r, "created_at"),
    updatedAt: iso(r, "updated_at")
  };
}

function outboxRow(job: OutboxJob): Record<string, unknown> {
  return {
    id: job.id,
    game_id: job.gameId ?? null,
    target_type: job.targetType,
    destination: job.destination,
    recipient_handle: job.recipientHandle ?? null,
    text: job.text,
    provider: job.provider,
    idempotency_key: job.idempotencyKey,
    status: job.status,
    attempts: job.attempts,
    next_attempt_at: job.nextAttemptAt,
    replying_to_recipient: job.replyingToRecipient,
    last_error: job.lastError ?? null,
    created_at: job.createdAt,
    updated_at: job.updatedAt
  };
}

function mapInbound(row: unknown): InboundJob {
  const r = row as Record<string, unknown>;
  return {
    id: String(r.id),
    provider: String(r.provider) as MessagingProviderName,
    providerEventId: String(r.provider_event_id),
    event: r.event_json as InboundEvent,
    status: String(r.status) as InboundJobStatus,
    attempts: Number(r.attempts ?? 0),
    runAt: iso(r, "run_at"),
    dedupeKey: String(r.dedupe_key),
    lastError: typeof r.last_error === "string" ? r.last_error : undefined,
    createdAt: iso(r, "created_at"),
    updatedAt: iso(r, "updated_at")
  };
}

function inboundRow(job: InboundJob): Record<string, unknown> {
  return {
    id: job.id,
    provider: job.provider,
    provider_event_id: job.providerEventId,
    event_json: job.event,
    status: job.status,
    attempts: job.attempts,
    run_at: job.runAt,
    dedupe_key: job.dedupeKey,
    last_error: job.lastError ?? null,
    created_at: job.createdAt,
    updated_at: job.updatedAt
  };
}

function mapTask(row: unknown): ScheduledTask {
  const r = row as Record<string, unknown>;
  return {
    id: String(r.id),
    gameId: typeof r.game_id === "string" ? r.game_id : undefined,
    kind: String(r.kind),
    runAt: iso(r, "run_at"),
    status: String(r.status) as ScheduledTask["status"],
    dedupeKey: String(r.dedupe_key),
    payload: (r.payload_json ?? {}) as Record<string, unknown>,
    attempts: Number(r.attempts ?? 0),
    lastError: typeof r.last_error === "string" ? r.last_error : undefined,
    createdAt: iso(r, "created_at"),
    updatedAt: iso(r, "updated_at")
  };
}

function isUnique(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "23505";
}

export function createDatabaseMessagingStore(db: ConditionalDatabaseClient): MessagingStore {
  const updateWhere = () => requiredUpdateWhere(db);
  return {
    async claimWebhookEvent(input) {
      try {
        await db.insert("webhook_events", {
          event_id: input.eventId,
          message_id: input.messageId ?? null,
          type: input.type,
          status: "received"
        });
        return "claimed";
      } catch (error) {
        if (isUnique(error)) return "duplicate";
        throw error;
      }
    },

    async insertInboundJob(job) {
      try {
        await db.insert("inbound_jobs", inboundRow(job));
        return "inserted";
      } catch (error) {
        if (isUnique(error)) return "duplicate";
        throw error;
      }
    },

    async listDueInboundJobs(now, limit) {
      const rows = await db.selectMany("inbound_jobs", {
        filters: [
          { column: "status", operator: "eq", value: "queued" },
          { column: "run_at", operator: "lte", value: now.toISOString() }
        ],
        orderBy: { column: "run_at", ascending: true },
        limit
      });
      return rows.map(mapInbound);
    },

    async claimInboundJob(id, now) {
      const updated = await updateWhere()("inbound_jobs", { status: "processing", updated_at: now.toISOString() }, [
        { column: "id", operator: "eq", value: id },
        { column: "status", operator: "eq", value: "queued" }
      ]);
      if (!updated) return null;
      const row = await db.selectById("inbound_jobs", id);
      return row ? mapInbound(row) : null;
    },

    async completeInboundJob(id) {
      await db.updateById("inbound_jobs", id, { status: "processed", updated_at: new Date().toISOString() });
    },

    async failInboundJob(id, error, nextRunAt) {
      const current = await db.selectById("inbound_jobs", id);
      const attempts = Number((current as Record<string, unknown> | null)?.attempts ?? 0) + 1;
      await db.updateById("inbound_jobs", id, {
        status: nextRunAt ? "queued" : "dead",
        attempts,
        run_at: nextRunAt?.toISOString() ?? null,
        last_error: error,
        updated_at: new Date().toISOString()
      });
    },

    async insertOutbox(job) {
      try {
        await db.insert("outbox", outboxRow(job));
        return "inserted";
      } catch (error) {
        if (isUnique(error)) return "duplicate";
        throw error;
      }
    },

    async listDueOutbox(now, limit) {
      const rows = await db.selectMany("outbox", {
        filters: [
          { column: "status", operator: "eq", value: "queued" },
          { column: "next_attempt_at", operator: "lte", value: now.toISOString() }
        ],
        orderBy: { column: "next_attempt_at", ascending: true },
        limit
      });
      return rows.map(mapOutbox);
    },

    async claimOutbox(id, now) {
      const updated = await updateWhere()("outbox", { status: "sending", claimed_at: now.toISOString(), updated_at: now.toISOString() }, [
        { column: "id", operator: "eq", value: id },
        { column: "status", operator: "eq", value: "queued" }
      ]);
      if (!updated) return null;
      const row = await db.selectById("outbox", id);
      return row ? mapOutbox(row) : null;
    },

    async markOutboxSent(id) {
      await db.updateById("outbox", id, { status: "sent", updated_at: new Date().toISOString() });
    },

    async retryOutbox(id, error, nextAttemptAt, incrementAttempt) {
      const current = await db.selectById("outbox", id);
      const attempts = Number((current as Record<string, unknown> | null)?.attempts ?? 0) + (incrementAttempt ? 1 : 0);
      await db.updateById("outbox", id, {
        status: nextAttemptAt ? "queued" : "dead",
        attempts,
        next_attempt_at: nextAttemptAt?.toISOString() ?? null,
        last_error: error,
        updated_at: new Date().toISOString()
      });
    },

    async suppressOutbox(id, reason) {
      await db.updateById("outbox", id, { status: "suppressed", last_error: reason, updated_at: new Date().toISOString() });
    },

    async listDueScheduledTasks(now, limit) {
      const rows = await db.selectMany("scheduled_tasks", {
        filters: [
          { column: "status", operator: "eq", value: "queued" },
          { column: "run_at", operator: "lte", value: now.toISOString() }
        ],
        orderBy: { column: "run_at", ascending: true },
        limit
      });
      return rows.map(mapTask);
    },

    async claimScheduledTask(id, now) {
      const updated = await updateWhere()("scheduled_tasks", { status: "processing", updated_at: now.toISOString() }, [
        { column: "id", operator: "eq", value: id },
        { column: "status", operator: "eq", value: "queued" }
      ]);
      if (!updated) return null;
      const row = await db.selectById("scheduled_tasks", id);
      return row ? mapTask(row) : null;
    },

    async completeScheduledTask(id) {
      await db.updateById("scheduled_tasks", id, { status: "processed", updated_at: new Date().toISOString() });
    },

    async failScheduledTask(id, error, nextRunAt) {
      const current = await db.selectById("scheduled_tasks", id);
      const attempts = Number((current as Record<string, unknown> | null)?.attempts ?? 0) + 1;
      await db.updateById("scheduled_tasks", id, {
        status: nextRunAt ? "queued" : "dead",
        attempts,
        run_at: nextRunAt?.toISOString() ?? null,
        last_error: error,
        updated_at: new Date().toISOString()
      });
    },

    async incrementWindow(key, windowStart) {
      await db.insert("send_windows", {
        id: randomUUID(),
        window_key: key,
        window_start: windowStart.toISOString()
      });
      return db.count("send_windows", [
        { column: "window_key", operator: "eq", value: key },
        { column: "window_start", operator: "eq", value: windowStart.toISOString() }
      ]);
    },

    async isOptedOut(handle) {
      const salt = process.env.HANDLE_HASH_SALT ?? "development-only-handle-salt";
      const hash = createHash("sha256").update(`${salt}:${handle}`).digest("hex");
      const row = await db.selectOneBy("opt_outs", "handle_hash", hash).catch(() => null);
      if (row) return true;
      const suppressionHash = hashPhone(handle);
      const suppression = await db.selectOneBy("suppression_list", "handle_hash", suppressionHash).catch(() => null) as { removed_at?: string | null } | null;
      return Boolean(suppression && !suppression.removed_at);
    },

    async logOutbound(job, providerMessageId) {
      if (!job.gameId) return;
      await db.insert("messages", {
        game_id: job.gameId,
        chat_id: job.destination,
        direction: "out",
        linq_message_id: providerMessageId,
        kind: "text",
        body_redacted: redactText(job.text),
        agent: "system",
        guardian_verdict: "na"
      }).catch(() => undefined);
    }
  };
}
