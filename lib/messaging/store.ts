import { randomUUID } from "node:crypto";
import type { DatabaseClient, DbFilter } from "../db/client";
import { webhookEvents } from "../db/webhook-events";
import { redactText } from "../security/redaction";
import { handleHash as trustHandleHash } from "../trust/handles";
import { handleHash } from "../trust/handles";
import type { InboundEvent, MessagingProviderName } from "./types";

export type OutboxStatus = "queued" | "sending" | "sent" | "failed" | "dead" | "suppressed";

export interface OutboxJob {
  id: string;
  gameId?: string;
  targetType: "direct" | "group" | "group_create";
  destination: string;
  recipientHandle?: string;
  text: string;
  provider: MessagingProviderName;
  idempotencyKey: string;
  status: OutboxStatus;
  attempts: number;
  nextAttemptAt: string;
  replyingToRecipient: boolean;
  /** One legally required final compliance confirmation; bypasses suppression at delivery. */
  system?: boolean;
  groupTitle?: string;
  recipientHandles?: string[];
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
  markWebhookEventProcessed(eventId: string): Promise<void>;
  markWebhookEventFailed(eventId: string, error: string): Promise<void>;
  insertInboundJob(job: InboundJob): Promise<"inserted" | "duplicate">;
  findInboundJobByDedupeKey(dedupeKey: string): Promise<InboundJob | null>;
  listDueInboundJobs(now: Date, limit: number): Promise<InboundJob[]>;
  recoverStuckInboundJobs(cutoff: Date, now: Date, limit: number): Promise<number>;
  claimInboundJob(id: string, now: Date): Promise<InboundJob | null>;
  completeInboundJob(id: string): Promise<void>;
  failInboundJob(id: string, error: string, nextRunAt: Date | null): Promise<void>;

  insertOutbox(job: OutboxJob): Promise<"inserted" | "duplicate">;
  listDueOutbox(now: Date, limit: number): Promise<OutboxJob[]>;
  recoverStuckOutbox(cutoff: Date, now: Date, limit: number): Promise<number>;
  claimOutbox(id: string, now: Date): Promise<OutboxJob | null>;
  markOutboxSent(id: string, providerMessageId: string): Promise<void>;
  retryOutbox(id: string, error: string, nextAttemptAt: Date | null, incrementAttempt: boolean): Promise<void>;
  suppressOutbox(id: string, reason: string): Promise<void>;

  insertScheduledTask(task: ScheduledTask): Promise<"inserted" | "duplicate">;
  listDueScheduledTasks(now: Date, limit: number): Promise<ScheduledTask[]>;
  recoverStuckScheduledTasks(cutoff: Date, now: Date, limit: number): Promise<number>;
  claimScheduledTask(id: string, now: Date): Promise<ScheduledTask | null>;
  completeScheduledTask(id: string): Promise<void>;
  failScheduledTask(id: string, error: string, nextRunAt: Date | null): Promise<void>;

  readWindow(key: string, windowStart: Date): Promise<number>;
  incrementWindow(key: string, windowStart: Date, limit?: number): Promise<number>;
  isOptedOut(handle: string): Promise<boolean>;
  setGameGroupRef?(gameId: string, groupRef: string): Promise<void>;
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
  return String((row as Record<string, unknown>)[key] ?? "");
}

function payloadObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? { ...(value as Record<string, unknown>) } : {};
}

function mergePayload(row: unknown, patch: Record<string, unknown>): Record<string, unknown> {
  const current = typeof row === "object" && row !== null ? payloadObject((row as Record<string, unknown>).payload_json) : {};
  return { ...current, ...patch };
}

function mapOutbox(row: unknown): OutboxJob {
  const r = row as Record<string, unknown>;
  const payload = payloadObject(r.payload_json);
  const databaseStatus = String(r.status);
  const suppressed = payload.suppressed === true;
  return {
    id: String(r.id),
    gameId: typeof r.game_id === "string" ? r.game_id : undefined,
    targetType: payload.target_type === "group" || payload.target_type === "group_create" ? payload.target_type : "direct",
    destination: String(r.chat_id ?? payload.destination ?? ""),
    recipientHandle: typeof payload.recipient_handle === "string" ? payload.recipient_handle : undefined,
    text: String(payload.text ?? ""),
    provider: String(r.provider ?? payload.provider ?? "console") as MessagingProviderName,
    idempotencyKey: String(r.idempotency_key),
    status: (suppressed ? "suppressed" : databaseStatus) as OutboxStatus,
    attempts: Number(r.attempts ?? 0),
    nextAttemptAt: iso(r, "next_attempt_at") || iso(r, "not_before"),
    replyingToRecipient: payload.replying_to_recipient === true,
    system: payload.system === true,
    groupTitle: typeof payload.group_title === "string" ? payload.group_title : undefined,
    recipientHandles: Array.isArray(payload.recipient_handles) ? payload.recipient_handles.map(String) : undefined,
    lastError: typeof payload.last_error === "string" ? payload.last_error : undefined,
    createdAt: iso(r, "created_at"),
    updatedAt: iso(r, "updated_at")
  };
}

function isFinalOutboxRow(row: unknown): boolean {
  const payload = payloadObject((row as Record<string, unknown>).payload_json);
  return typeof payload.target_type === "string";
}

function outboxRow(job: OutboxJob, recipientHash: (handle: string) => string): Record<string, unknown> {
  return {
    id: job.id,
    game_id: job.gameId ?? null,
    chat_id: job.destination,
    payload_json: {
      target_type: job.targetType,
      recipient_handle: job.recipientHandle ?? null,
      text: job.text,
      replying_to_recipient: job.replyingToRecipient,
      system: job.system === true,
      group_title: job.groupTitle ?? null,
      recipient_handles: job.recipientHandles ?? null,
      last_error: job.lastError ?? null,
      suppressed: job.status === "suppressed"
    },
    not_before: job.nextAttemptAt,
    status: job.status === "suppressed" ? "dead" : job.status,
    attempts: job.attempts,
    idempotency_key: job.idempotencyKey,
    next_attempt_at: job.nextAttemptAt,
    claimed_at: null,
    provider: job.provider,
    recipient_hash: recipientHash(job.recipientHandle ?? job.destination),
    created_at: job.createdAt,
    updated_at: job.updatedAt
  };
}

function mapInboundStatus(status: string): InboundJobStatus {
  if (status === "claimed") return "processing";
  if (status === "done") return "processed";
  return status as InboundJobStatus;
}

function databaseInboundStatus(status: InboundJobStatus): string {
  if (status === "processing") return "claimed";
  if (status === "processed") return "done";
  return status;
}

function mapInbound(row: unknown): InboundJob {
  const r = row as Record<string, unknown>;
  const payload = payloadObject(r.payload_json);
  return {
    id: String(r.id),
    provider: String(r.provider) as MessagingProviderName,
    providerEventId: String(payload.provider_event_id ?? r.dedupe_key),
    event: payload.event as InboundEvent,
    status: mapInboundStatus(String(r.status)),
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
    game_id: null,
    payload_json: {
      provider_event_id: job.providerEventId,
      event: job.event
    },
    status: databaseInboundStatus(job.status),
    attempts: job.attempts,
    run_at: job.runAt,
    dedupe_key: job.dedupeKey,
    last_error: job.lastError ?? null,
    created_at: job.createdAt,
    updated_at: job.updatedAt
  };
}

function mapTaskStatus(status: string): ScheduledTask["status"] {
  if (status === "claimed") return "processing";
  if (status === "done") return "processed";
  return status as ScheduledTask["status"];
}

function databaseTaskStatus(status: ScheduledTask["status"]): string {
  if (status === "processing") return "claimed";
  if (status === "processed") return "done";
  return status;
}

function mapTask(row: unknown): ScheduledTask {
  const r = row as Record<string, unknown>;
  return {
    id: String(r.id),
    gameId: typeof r.game_id === "string" ? r.game_id : undefined,
    kind: String(r.kind),
    runAt: iso(r, "run_at"),
    status: mapTaskStatus(String(r.status)),
    dedupeKey: String(r.dedupe_key ?? ""),
    payload: payloadObject(r.payload_json),
    attempts: Number(r.attempts ?? 0),
    lastError: typeof r.last_error === "string" ? r.last_error : undefined,
    createdAt: iso(r, "created_at"),
    updatedAt: iso(r, "updated_at")
  };
}

function scheduledTaskRow(task: ScheduledTask): Record<string, unknown> {
  return {
    id: task.id,
    game_id: task.gameId ?? null,
    kind: task.kind,
    run_at: task.runAt,
    status: databaseTaskStatus(task.status),
    dedupe_key: task.dedupeKey || null,
    payload_json: task.payload,
    attempts: task.attempts,
    last_error: task.lastError ?? null,
    created_at: task.createdAt,
    updated_at: task.updatedAt
  };
}

function isUnique(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "23505";
}

function windowParts(key: string): { scope: string; key: string } {
  const separator = key.indexOf(":");
  if (separator < 0) return { scope: "provider", key };
  return { scope: key.slice(0, separator), key: key.slice(separator + 1) };
}

export function createDatabaseMessagingStore(db: ConditionalDatabaseClient): MessagingStore {
  const updateWhere = () => requiredUpdateWhere(db);
  return {
    async claimWebhookEvent(input) {
      const result = await webhookEvents.claim({
        eventId: input.eventId,
        messageId: input.messageId ?? null,
        type: input.type
      }, db);
      return result.outcome;
    },

    async markWebhookEventProcessed(eventId) {
      await webhookEvents.markProcessed(eventId, db);
    },

    async markWebhookEventFailed(eventId, error) {
      await webhookEvents.markFailed(eventId, db);
      const current = await db.selectOneBy("webhook_events", "event_id", eventId);
      await db.updateByColumn("webhook_events", "event_id", eventId, {
        payload_json: mergePayload(current, { last_error: error })
      });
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

    async findInboundJobByDedupeKey(dedupeKey) {
      const row = await db.selectOneBy("inbound_jobs", "dedupe_key", dedupeKey);
      return row ? mapInbound(row) : null;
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

    async recoverStuckInboundJobs(cutoff, now, limit) {
      const rows = await db.selectMany("inbound_jobs", {
        filters: [
          { column: "status", operator: "eq", value: "claimed" },
          { column: "updated_at", operator: "lt", value: cutoff.toISOString() }
        ],
        orderBy: { column: "updated_at", ascending: true },
        limit
      });
      let recovered = 0;
      for (const row of rows) {
        const r = row as Record<string, unknown>;
        const attempts = Number(r.attempts ?? 0) + 1;
        const dead = attempts >= 8;
        const updated = await updateWhere()("inbound_jobs", {
          status: dead ? "dead" : "queued",
          attempts,
          run_at: now.toISOString(),
          last_error: "runner_crashed_or_stale_claim",
          updated_at: now.toISOString()
        }, [
          { column: "id", operator: "eq", value: String(r.id) },
          { column: "status", operator: "eq", value: "claimed" }
        ]);
        recovered += updated;
      }
      return recovered;
    },

    async claimInboundJob(id, now) {
      const updated = await updateWhere()("inbound_jobs", { status: "claimed", updated_at: now.toISOString() }, [
        { column: "id", operator: "eq", value: id },
        { column: "status", operator: "eq", value: "queued" },
        { column: "run_at", operator: "lte", value: now.toISOString() }
      ]);
      if (!updated) return null;
      const row = await db.selectById("inbound_jobs", id);
      return row ? mapInbound(row) : null;
    },

    async completeInboundJob(id) {
      await db.updateById("inbound_jobs", id, { status: "done", updated_at: new Date().toISOString() });
    },

    async failInboundJob(id, error, nextRunAt) {
      const current = await db.selectById("inbound_jobs", id);
      const attempts = Number((current as Record<string, unknown> | null)?.attempts ?? 0) + 1;
      await db.updateById("inbound_jobs", id, {
        status: nextRunAt ? "queued" : "dead",
        attempts,
        run_at: nextRunAt?.toISOString() ?? (current as Record<string, unknown> | null)?.run_at,
        last_error: error,
        updated_at: new Date().toISOString()
      });
    },

    async insertOutbox(job) {
      try {
        await db.insert("outbox", outboxRow(job, trustHandleHash));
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
      return rows.filter(isFinalOutboxRow).map(mapOutbox);
    },

    async recoverStuckOutbox(cutoff, now, limit) {
      const rows = await db.selectMany("outbox", {
        filters: [
          { column: "status", operator: "eq", value: "sending" },
          { column: "claimed_at", operator: "lt", value: cutoff.toISOString() }
        ],
        orderBy: { column: "claimed_at", ascending: true },
        limit
      });
      let recovered = 0;
      for (const row of rows) {
        const r = row as Record<string, unknown>;
        const attempts = Number(r.attempts ?? 0) + 1;
        const dead = attempts >= 8;
        const updated = await updateWhere()("outbox", {
          status: dead ? "dead" : "queued",
          attempts,
          not_before: now.toISOString(),
          next_attempt_at: now.toISOString(),
          payload_json: mergePayload(row, { last_error: "runner_crashed_or_stale_claim" }),
          updated_at: now.toISOString()
        }, [
          { column: "id", operator: "eq", value: String(r.id) },
          { column: "status", operator: "eq", value: "sending" }
        ]);
        recovered += updated;
      }
      return recovered;
    },

    async claimOutbox(id, now) {
      const updated = await updateWhere()("outbox", { status: "sending", claimed_at: now.toISOString(), updated_at: now.toISOString() }, [
        { column: "id", operator: "eq", value: id },
        { column: "status", operator: "eq", value: "queued" },
        { column: "next_attempt_at", operator: "lte", value: now.toISOString() }
      ]);
      if (!updated) return null;
      const row = await db.selectById("outbox", id);
      return row ? mapOutbox(row) : null;
    },

    async markOutboxSent(id, providerMessageId) {
      const current = await db.selectById("outbox", id);
      await db.updateById("outbox", id, {
        status: "sent",
        payload_json: mergePayload(current, { provider_message_id: providerMessageId, last_error: null }),
        updated_at: new Date().toISOString()
      });
    },

    async retryOutbox(id, error, nextAttemptAt, incrementAttempt) {
      const current = await db.selectById("outbox", id);
      const attempts = Number((current as Record<string, unknown> | null)?.attempts ?? 0) + (incrementAttempt ? 1 : 0);
      const nextAt = nextAttemptAt?.toISOString() ?? null;
      await db.updateById("outbox", id, {
        status: nextAttemptAt ? "queued" : "dead",
        attempts,
        not_before: nextAt ?? (current as Record<string, unknown> | null)?.not_before,
        next_attempt_at: nextAt,
        payload_json: mergePayload(current, { last_error: error }),
        updated_at: new Date().toISOString()
      });
    },

    async suppressOutbox(id, reason) {
      const current = await db.selectById("outbox", id);
      await db.updateById("outbox", id, {
        status: "dead",
        payload_json: mergePayload(current, { suppressed: true, last_error: reason }),
        updated_at: new Date().toISOString()
      });
    },

    async insertScheduledTask(task) {
      try {
        await db.insert("scheduled_tasks", scheduledTaskRow(task));
        return "inserted";
      } catch (error) {
        if (isUnique(error)) return "duplicate";
        throw error;
      }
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

    async recoverStuckScheduledTasks(cutoff, now, limit) {
      const rows = await db.selectMany("scheduled_tasks", {
        filters: [
          { column: "status", operator: "eq", value: "claimed" },
          { column: "updated_at", operator: "lt", value: cutoff.toISOString() }
        ],
        orderBy: { column: "updated_at", ascending: true },
        limit
      });
      let recovered = 0;
      for (const row of rows) {
        const r = row as Record<string, unknown>;
        const attempts = Number(r.attempts ?? 0) + 1;
        const dead = attempts >= 8;
        const updated = await updateWhere()("scheduled_tasks", {
          status: dead ? "dead" : "queued",
          attempts,
          run_at: now.toISOString(),
          last_error: "runner_crashed_or_stale_claim",
          updated_at: now.toISOString()
        }, [
          { column: "id", operator: "eq", value: String(r.id) },
          { column: "status", operator: "eq", value: "claimed" }
        ]);
        recovered += updated;
      }
      return recovered;
    },

    async claimScheduledTask(id, now) {
      const updated = await updateWhere()("scheduled_tasks", { status: "claimed", updated_at: now.toISOString() }, [
        { column: "id", operator: "eq", value: id },
        { column: "status", operator: "eq", value: "queued" },
        { column: "run_at", operator: "lte", value: now.toISOString() }
      ]);
      if (!updated) return null;
      const row = await db.selectById("scheduled_tasks", id);
      return row ? mapTask(row) : null;
    },

    async completeScheduledTask(id) {
      await db.updateById("scheduled_tasks", id, { status: "done", updated_at: new Date().toISOString() });
    },

    async failScheduledTask(id, error, nextRunAt) {
      const current = await db.selectById("scheduled_tasks", id);
      const attempts = Number((current as Record<string, unknown> | null)?.attempts ?? 0) + 1;
      await db.updateById("scheduled_tasks", id, {
        status: nextRunAt ? "queued" : "dead",
        attempts,
        run_at: nextRunAt?.toISOString() ?? (current as Record<string, unknown> | null)?.run_at,
        last_error: error,
        updated_at: new Date().toISOString()
      });
    },

    async readWindow(key, windowStart) {
      const parts = windowParts(key);
      const rows = await db.selectMany("send_windows", {
        filters: [
          { column: "scope", operator: "eq", value: parts.scope },
          { column: "key", operator: "eq", value: parts.key },
          { column: "window_start", operator: "eq", value: windowStart.toISOString() }
        ],
        limit: 1
      });
      return Number((rows[0] as { count?: number } | undefined)?.count ?? 0);
    },

    async incrementWindow(key, windowStart, limit) {
      const parts = windowParts(key);
      const start = windowStart.toISOString();
      for (;;) {
        try {
          const inserted = await db.insert("send_windows", {
            id: randomUUID(),
            scope: parts.scope,
            key: parts.key,
            window_start: start,
            count: 1,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          }) as { count?: number };
          return Number(inserted.count ?? 1);
        } catch (error) {
          if (!isUnique(error)) throw error;
        }
        const rows = await db.selectMany("send_windows", {
          filters: [
            { column: "scope", operator: "eq", value: parts.scope },
            { column: "key", operator: "eq", value: parts.key },
            { column: "window_start", operator: "eq", value: start }
          ],
          limit: 1
        });
        const row = rows[0] as { id?: string; count?: number } | undefined;
        if (!row?.id) throw new Error("send_windows row missing after unique-key race");
        const currentCount = Number(row.count ?? 0);
        if (limit !== undefined && currentCount >= limit) return currentCount + 1;
        const updated = await updateWhere()("send_windows", { count: currentCount + 1, updated_at: new Date().toISOString() }, [
          { column: "id", operator: "eq", value: row.id },
          { column: "count", operator: "eq", value: currentCount }
        ]);
        if (updated) return currentCount + 1;
        // A concurrent flusher won the compare-and-set; reread and retry.
      }
    },

    async setGameGroupRef(gameId, groupRef) {
      await db.updateById("games", gameId, {
        group_ref: groupRef,
        updated_at: new Date().toISOString()
      });
    },

    async isOptedOut(handle) {
      // Final-delivery suppression is a legal control, so it fails closed by
      // throwing on database errors rather than trusting a fail-open helper.
      const row = await db.selectOneBy("opt_outs", "handle_hash", handleHash(handle)) as { lifted_at?: string | null } | null;
      return Boolean(row && !row.lifted_at);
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
