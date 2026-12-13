import {
  outboxSchema,
  type OutboxMessage,
  type OutboxMessageInsert,
  type OutboxMessageUpdate
} from "../types/database";
import { getDatabaseClient, type DatabaseClient } from "./client";
import { isUniqueViolation } from "./errors";
import { createTableHelper } from "./table-helper";

const base = createTableHelper<OutboxMessage, OutboxMessageInsert, OutboxMessageUpdate>("outbox", outboxSchema);

export type EnqueueOutboxResult =
  | { outcome: "queued"; message: OutboxMessage }
  | { outcome: "duplicate"; message: OutboxMessage };

async function enqueue(input: OutboxMessageInsert, client?: DatabaseClient): Promise<EnqueueOutboxResult> {
  const db = client ?? getDatabaseClient();
  const values: OutboxMessageInsert = {
    ...input,
    not_before: input.not_before ?? new Date().toISOString(),
    status: "queued",
    attempts: 0
  };

  try {
    const message = await base.create(values, db);
    return { outcome: "queued", message };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await db.selectOneBy("outbox", "idempotency_key", values.idempotency_key);
    if (existing) return { outcome: "duplicate", message: outboxSchema.parse(existing) };
    throw error;
  }
}

async function listDue(now: Date = new Date(), limit = 30, client?: DatabaseClient): Promise<OutboxMessage[]> {
  const rows = await (client ?? getDatabaseClient()).selectMany("outbox", {
    filters: [
      { column: "status", operator: "eq", value: "queued" },
      { column: "not_before", operator: "lte", value: now.toISOString() }
    ],
    orderBy: { column: "not_before", ascending: true },
    limit
  });
  return rows.map((row) => outboxSchema.parse(row));
}

async function markSent(id: string, client?: DatabaseClient): Promise<OutboxMessage | null> {
  return base.update(id, { status: "sent" }, client);
}

const MAX_OUTBOX_ATTEMPTS = 8;

/** Exponential backoff for outbound retries: 30s, 1m, 2m ... capped at 15 minutes. */
export function outboxBackoffMs(attempts: number): number {
  return Math.min(30_000 * 2 ** Math.max(0, attempts - 1), 15 * 60_000);
}

/**
 * Records a send failure. The message goes back to `queued` with an
 * exponentially-backed-off not_before until it exhausts MAX_OUTBOX_ATTEMPTS,
 * when it becomes `dead` and needs a human. Permanent provider rejections
 * (4xx other than 429) dead-letter immediately because retrying cannot help.
 */
async function markFailed(
  id: string,
  client?: DatabaseClient,
  options: { permanent?: boolean; now?: Date } = {}
): Promise<OutboxMessage | null> {
  const db = client ?? getDatabaseClient();
  const current = await base.getById(id, db);
  if (!current) return null;
  const attempts = current.attempts + 1;
  if (options.permanent || attempts >= MAX_OUTBOX_ATTEMPTS) {
    console.error(`outbox.dead id=${id} attempts=${attempts} permanent=${options.permanent === true} alert=dead_letter`);
    return base.update(id, { status: "dead", attempts }, db);
  }
  const retryAt = new Date((options.now ?? new Date()).getTime() + outboxBackoffMs(attempts)).toISOString();
  return base.update(id, { status: "queued", attempts, not_before: retryAt }, db);
}

async function countByStatus(status: OutboxMessage["status"], client?: DatabaseClient): Promise<number> {
  return (client ?? getDatabaseClient()).count("outbox", [{ column: "status", operator: "eq", value: status }]);
}

export const outbox = {
  ...base,
  enqueue,
  listDue,
  markSent,
  markFailed,
  countByStatus
};
