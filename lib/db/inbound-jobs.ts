import { inboundJobSchema, type InboundJob, type InboundJobInsert, type InboundJobUpdate } from "../types/database";
import { getDatabaseClient, type DatabaseClient } from "./client";
import { isUniqueViolation } from "./errors";
import { createTableHelper } from "./table-helper";
import { casUpdate } from "./cas";

const base = createTableHelper<InboundJob, InboundJobInsert, InboundJobUpdate>("inbound_jobs", inboundJobSchema);

/**
 * Durable inbound webhook jobs. The webhook handler stores the payload and
 * returns 200 immediately; processors claim rows with conditional updates so
 * at-least-once delivery and replays are harmless.
 */

async function enqueue(input: InboundJobInsert, client?: DatabaseClient): Promise<InboundJob> {
  const db = client ?? getDatabaseClient();
  const values: InboundJobInsert = {
    game_id: null,
    status: "queued",
    attempts: 0,
    last_error: null,
    ...input
  };
  try {
    return await base.create(values, db);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await db.selectOneBy("inbound_jobs", "dedupe_key", values.dedupe_key);
    if (!existing) throw error;
    return inboundJobSchema.parse(existing);
  }
}

async function claim(id: string, client?: DatabaseClient): Promise<InboundJob | null> {
  const db = client ?? getDatabaseClient();
  const updated = await casUpdate(
    "inbound_jobs",
    { status: "claimed", attempts: 0 },
    [
      { column: "id", operator: "eq", value: id },
      { column: "status", operator: "eq", value: "queued" }
    ],
    db
  );
  if (updated === 0) return null;
  const row = await db.selectById("inbound_jobs", id);
  return row ? inboundJobSchema.parse(row) : null;
}

async function listDue(nowIso: string, limit = 25, client?: DatabaseClient): Promise<InboundJob[]> {
  const db = client ?? getDatabaseClient();
  const rows = await db.selectMany("inbound_jobs", {
    filters: [
      { column: "status", operator: "eq", value: "queued" },
      { column: "run_at", operator: "lte", value: nowIso }
    ],
    orderBy: { column: "run_at", ascending: true },
    limit
  });
  return rows.map((row) => inboundJobSchema.parse(row));
}

export const inboundJobs = { ...base, enqueue, claim, listDue };
