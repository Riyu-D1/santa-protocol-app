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
    if (!existing) throw error;
    const parsed = jobSchema.parse(existing);
    // A terminal job row must not block fresh work under the same key: reset it
    // to queued so e.g. a game that loses and regains its third player gets a
    // real retry rather than a dead dedupe hit. The reset is a compare-and-set
    // on the terminal status itself: if the row was already revived and claimed
    // by a runner in the meantime, the CAS matches zero rows and the active
    // claim is left alone.
    if (parsed.status === "done" || parsed.status === "dead") {
      const patch = { status: "queued", attempts: 0, run_at: values.run_at, last_error: null, payload_json: values.payload_json ?? parsed.payload_json };
      for (const terminal of ["done", "dead"] as const) {
        if (parsed.status !== terminal) continue;
        const reset = await casUpdate(
          "jobs",
          patch,
          [
            { column: "id", operator: "eq", value: parsed.id },
            { column: "status", operator: "eq", value: terminal }
          ],
          client
        );
        if (reset > 0) {
          return { outcome: "queued", job: jobSchema.parse({ ...parsed, ...patch }) };
        }
      }
    }
    return { outcome: "duplicate", job: parsed };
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

/**
 * Jobs stuck in `running` past the stale threshold: the instance that claimed
 * them died mid-execution. Resetting them to queued lets the next drain retry
 * (or eventually dead-letter) instead of losing them forever. Safe because
 * handlers are idempotent.
 */
async function requeueStaleRunning(staleBefore: Date, client?: DatabaseClient): Promise<number> {
  return casUpdate(
    "jobs",
    { status: "queued" },
    [
      { column: "status", operator: "eq", value: "running" },
      { column: "updated_at", operator: "lt", value: staleBefore.toISOString() }
    ],
    client
  );
}

async function countByStatus(status: Job["status"], client?: DatabaseClient): Promise<number> {
  return (client ?? getDatabaseClient()).count("jobs", [{ column: "status", operator: "eq", value: status }]);
}

export const jobs = {
  ...base,
  enqueue,
  listDue,
  claim,
  requeueStaleRunning,
  countByStatus
};
