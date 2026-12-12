import { jobs as jobsTable, type DatabaseClient } from "../db";
import type { Job } from "../types/database";

/**
 * Durable Postgres-backed job queue.
 *
 * Why not pg-boss/graphile-worker: those need a long-running worker process,
 * and this app deploys to Vercel serverless where nothing long-running exists.
 * Why not Vercel Queues/Workflow: a paid platform dependency, and the brief
 * forbids signing up for paid services. A `jobs` table on the existing
 * Supabase Postgres gives durability, retries and dead-lettering with zero new
 * infrastructure; jobs are executed inline in webhook/cron requests (which
 * enqueue them) and the cron sweep is the backstop drainer.
 *
 * Semantics: at-least-once. Claiming is a compare-and-set update so exactly one
 * runner executes a job row even when two instances drain at the same moment.
 * Every handler must be idempotent; everything downstream keys off idempotency
 * keys already (outbox, polls, assignments).
 */

export type JobHandler = (payload: Record<string, unknown>, context: { db?: DatabaseClient; job: Job }) => Promise<void>;

export interface JobQueueDependencies {
  db?: DatabaseClient;
  now?: () => Date;
  handlers?: Partial<Record<string, JobHandler>>;
  maxAttempts?: number;
}

const registry = new Map<string, JobHandler>();

export function registerJobHandler(kind: string, handler: JobHandler): void {
  registry.set(kind, handler);
}

export async function enqueueJob(
  kind: string,
  payload: Record<string, unknown>,
  options: { idempotencyKey: string; runAt?: Date; db?: DatabaseClient; maxAttempts?: number }
): Promise<{ outcome: "queued" | "duplicate" }> {
  const result = await jobsTable.enqueue(
    {
      kind,
      payload_json: payload,
      idempotency_key: options.idempotencyKey,
      run_at: (options.runAt ?? new Date()).toISOString(),
      ...(options.maxAttempts ? { max_attempts: options.maxAttempts } : {})
    },
    options.db
  );
  return { outcome: result.outcome };
}

/** Exponential backoff: 30s, 1m, 2m, 4m ... capped at 15 minutes. */
export function backoffMs(attempts: number): number {
  return Math.min(30_000 * 2 ** Math.max(0, attempts - 1), 15 * 60_000);
}

const STALE_RUNNING_MS = 10 * 60_000;

export async function runDueJobs(deps: JobQueueDependencies = {}): Promise<{ ran: number; failed: number; dead: number }> {
  const db = deps.db;
  const now = deps.now?.() ?? new Date();
  // Recover jobs whose runner died after claiming them before looking for work.
  await jobsTable.requeueStaleRunning(new Date(now.getTime() - STALE_RUNNING_MS), db);
  const due = await jobsTable.listDue(now, 20, db);
  let ran = 0;
  let failed = 0;
  let dead = 0;

  for (const job of due) {
    const claimed = await jobsTable.claim(job.id, db);
    if (!claimed) continue;

    const handler = deps.handlers?.[job.kind] ?? registry.get(job.kind);
    if (!handler) {
      await jobsTable.update(job.id, { status: "dead", last_error: `no handler registered for kind ${job.kind}` }, db);
      dead += 1;
      console.error(`jobs.dead kind=${job.kind} reason=no_handler`);
      continue;
    }

    try {
      await handler(job.payload_json, { db, job });
      await jobsTable.update(job.id, { status: "done" }, db);
      ran += 1;
    } catch (error) {
      const attempts = job.attempts + 1;
      const message = error instanceof Error ? error.message.slice(0, 200) : "unknown";
      if (attempts >= (job.max_attempts ?? 8)) {
        await jobsTable.update(job.id, { status: "dead", attempts, last_error: message }, db);
        dead += 1;
        console.error(`jobs.dead kind=${job.kind} id=${job.id} attempts=${attempts} alert=dead_letter`);
      } else {
        const retryAt = new Date(now.getTime() + backoffMs(attempts)).toISOString();
        await jobsTable.update(job.id, { status: "queued", attempts, run_at: retryAt, last_error: message }, db);
        failed += 1;
      }
    }
  }

  return { ran, failed, dead };
}
