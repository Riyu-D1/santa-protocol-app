import { jobSchema, type Job, type JobInsert } from "../types/database";
import { getDatabaseClient, type DatabaseClient } from "./client";
import { isUniqueViolation } from "./errors";
import { createTableHelper } from "./table-helper";
import { casUpdate } from "./cas";

const base = createTableHelper<Job, JobInsert, Partial<Job>>("jobs", jobSchema);

export type EnqueueJobResult =
  | { outcome: "queued"; job: Job }
  | { outcome: "duplicate"; job: Job };

async function enqueue(input: JobInsert, client?: DatabaseClient): Promise<EnqueueJobResult> {
  const db = client ?? getDatabaseClient();
  const values: JobInsert = {
    run_at: new Date().toISOString(),
    status: "queued",
    attempts: 0,
    max_attempts: 8,
    last_error: null,
    ...input
  };
  try {
    const job = await base.create(values, db);
    return { outcome: "queued", job };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await db.selectOneBy("jobs", "idempotency_key", values.idempotency_key);
    if (existing) return { outcome: "duplicate", job: jobSchema.parse(existing) };
    throw error;
  }
}

async function listDue(now: Date, limit = 20, client?: DatabaseClient): Promise<Job[]> {
  const rows = await (client ?? getDatabaseClient()).selectMany("jobs", {
    filters: [
      { column: "status", operator: "eq", value: "queued" },
      { column: "run_at", operator: "lte", value: now.toISOString() }
    ],
    orderBy: { column: "run_at", ascending: true },
    limit
  });
  return rows.map((row) => jobSchema.parse(row));
}

/**
 * Compare-and-set claim: exactly one concurrent runner flips queued -> running
 * for a given row, so no job body executes twice even across instances.
 */
async function claim(id: string, client?: DatabaseClient): Promise<boolean> {
  const updated = await casUpdate(
    "jobs",
    { status: "running" },
    [
      { column: "id", operator: "eq", value: id },
      { column: "status", operator: "eq", value: "queued" }
    ],
    client
  );
  return updated > 0;
}

async function countByStatus(status: Job["status"], client?: DatabaseClient): Promise<number> {
  return (client ?? getDatabaseClient()).count("jobs", [{ column: "status", operator: "eq", value: status }]);
}

export const jobs = {
  ...base,
  enqueue,
  listDue,
  claim,
  countByStatus
};
