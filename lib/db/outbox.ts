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

async function markFailed(id: string, client?: DatabaseClient): Promise<OutboxMessage | null> {
  const db = client ?? getDatabaseClient();
  const current = await base.getById(id, db);
  if (!current) return null;
  return base.update(id, { status: "failed", attempts: current.attempts + 1 }, db);
}

export const outbox = {
  ...base,
  enqueue,
  listDue,
  markSent,
  markFailed
};
