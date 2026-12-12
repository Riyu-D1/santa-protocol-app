import { describe, expect, it } from "vitest";
import { backoffMs, enqueueJob, registerJobHandler, runDueJobs } from "./index";
import { MockMemoryDatabaseClient } from "../linq/testing/memory-db";

describe("enqueueJob", () => {
  it("dedupes by idempotency key", async () => {
    const db = new MockMemoryDatabaseClient();
    const first = await enqueueJob("kind", { a: 1 }, { idempotencyKey: "k", db });
    const second = await enqueueJob("kind", { a: 1 }, { idempotencyKey: "k", db });
    expect(first.outcome).toBe("queued");
    expect(second.outcome).toBe("duplicate");
    expect(db.rows("jobs")).toHaveLength(1);
  });
});

describe("backoffMs", () => {
  it("grows exponentially and caps at fifteen minutes", () => {
    expect(backoffMs(1)).toBe(30_000);
    expect(backoffMs(2)).toBe(60_000);
    expect(backoffMs(3)).toBe(120_000);
    expect(backoffMs(20)).toBe(15 * 60_000);
  });
});

describe("runDueJobs", () => {
  it("runs due jobs and marks them done", async () => {
    const db = new MockMemoryDatabaseClient();
    let ran = 0;
    await enqueueJob("test.count", {}, { idempotencyKey: "j1", db });
    const result = await runDueJobs({
      db,
      handlers: {
        "test.count": async () => {
          ran += 1;
        }
      }
    });
    expect(result).toEqual({ ran: 1, failed: 0, dead: 0 });
    expect(ran).toBe(1);
    expect(db.rows("jobs")[0].status).toBe("done");
  });

  it("does not run jobs scheduled in the future", async () => {
    const db = new MockMemoryDatabaseClient();
    const now = new Date("2026-12-01T00:00:00Z");
    await enqueueJob("test.future", {}, { idempotencyKey: "j2", runAt: new Date(now.getTime() + 60_000), db });
    const result = await runDueJobs({
      db,
      now: () => now,
      handlers: { "test.future": async () => undefined }
    });
    expect(result.ran).toBe(0);
  });

  it("requeues failures with exponential backoff", async () => {
    const db = new MockMemoryDatabaseClient();
    const now = new Date("2026-12-01T00:00:00Z");
    await enqueueJob("test.fail", {}, { idempotencyKey: "j3", runAt: now, db });
    const result = await runDueJobs({
      db,
      now: () => now,
      handlers: {
        "test.fail": async () => {
          throw new Error("boom");
        }
      }
    });
    expect(result.failed).toBe(1);
    const job = db.rows("jobs")[0];
    expect(job.status).toBe("queued");
    expect(job.attempts).toBe(1);
    expect(new Date(job.run_at as string).getTime()).toBe(now.getTime() + backoffMs(1));
    expect(job.last_error).toBe("boom");
  });

  it("dead-letters after max attempts", async () => {
    const db = new MockMemoryDatabaseClient();
    const now = new Date("2026-12-01T00:00:00Z");
    await enqueueJob("test.die", {}, { idempotencyKey: "j4", runAt: now, db, maxAttempts: 2 });
    const fail = async () => {
      throw new Error("always");
    };
    await runDueJobs({ db, now: () => now, handlers: { "test.die": fail } });
    // Second run: the retry is due in the future, so pull it forward manually.
    await db.updateById("jobs", db.rows("jobs")[0].id as string, { run_at: now.toISOString() });
    const second = await runDueJobs({ db, now: () => now, handlers: { "test.die": fail } });
    expect(second.dead).toBe(1);
    expect(db.rows("jobs")[0].status).toBe("dead");
  });

  it("claims each row exactly once under concurrent runners", async () => {
    const db = new MockMemoryDatabaseClient();
    await enqueueJob("test.race", {}, { idempotencyKey: "j5", db });
    let ran = 0;
    const handler = async () => {
      ran += 1;
    };
    await Promise.all([
      runDueJobs({ db, handlers: { "test.race": handler } }),
      runDueJobs({ db, handlers: { "test.race": handler } })
    ]);
    expect(ran).toBe(1);
  });

  it("dead-letters jobs with no registered handler", async () => {
    const db = new MockMemoryDatabaseClient();
    await enqueueJob("test.unhandled", {}, { idempotencyKey: "j6", db });
    const result = await runDueJobs({ db, handlers: {} });
    expect(result.dead).toBe(1);
  });

  it("runs handlers from the global registry", async () => {
    const db = new MockMemoryDatabaseClient();
    let ran = 0;
    registerJobHandler("test.registered", async () => {
      ran += 1;
    });
    await enqueueJob("test.registered", {}, { idempotencyKey: "j7", db });
    const result = await runDueJobs({ db });
    expect(result.ran).toBe(1);
    expect(ran).toBe(1);
  });
});

describe("runDueJobs stale-running recovery", () => {
  it("requeues jobs whose runner died after claiming them", async () => {
    const db = new MockMemoryDatabaseClient();
    const now = new Date("2026-12-01T00:00:00Z");
    await enqueueJob("test.stuck", {}, { idempotencyKey: "js1", runAt: now, db });
    // Simulate a crashed runner: claimed but never finished, long ago.
    await db.updateById("jobs", db.rows("jobs")[0].id as string, { status: "running" });
    // updateById stamps a fresh updated_at; overwrite it directly to age the claim.
    db.rows("jobs")[0].updated_at = new Date(now.getTime() - 30 * 60_000).toISOString();
    let ran = 0;
    const result = await runDueJobs({
      db,
      now: () => now,
      handlers: {
        "test.stuck": async () => {
          ran += 1;
        }
      }
    });
    expect(ran).toBe(1);
    expect(result.ran).toBe(1);
  });

  it("does not touch jobs that started running recently", async () => {
    const db = new MockMemoryDatabaseClient();
    const now = new Date();
    await enqueueJob("test.busy", {}, { idempotencyKey: "js2", runAt: now, db });
    await db.updateById("jobs", db.rows("jobs")[0].id as string, { status: "running" });
    const result = await runDueJobs({
      db,
      handlers: { "test.busy": async () => undefined }
    });
    expect(result.ran).toBe(0);
  });
});

describe("enqueueJob revival", () => {
  it("re-queues a done job when fresh work arrives under the same key", async () => {
    const db = new MockMemoryDatabaseClient();
    await enqueueJob("test.revive", {}, { idempotencyKey: "jr1", db });
    await db.updateById("jobs", db.rows("jobs")[0].id as string, { status: "done" });
    const again = await enqueueJob("test.revive", {}, { idempotencyKey: "jr1", db });
    expect(again.outcome).toBe("queued");
    expect(db.rows("jobs")[0].status).toBe("queued");
    expect(db.rows("jobs")).toHaveLength(1);
  });
});
