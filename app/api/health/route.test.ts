import { afterEach, describe, expect, it } from "vitest";
import { checkHealth } from "@/lib/health";
import { MockMemoryDatabaseClient } from "@/lib/linq/testing/memory-db";

const originalRehearsal = process.env.LINQ_REHEARSAL;
const originalLinqKey = process.env.LINQ_API_KEY;
const originalWebhookSecret = process.env.LINQ_WEBHOOK_SECRET;

afterEach(() => {
  for (const [key, value] of [
    ["LINQ_REHEARSAL", originalRehearsal],
    ["LINQ_API_KEY", originalLinqKey],
    ["LINQ_WEBHOOK_SECRET", originalWebhookSecret]
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("checkHealth", () => {
  it("reports ok with a working database and configured provider", async () => {
    process.env.LINQ_API_KEY = "test-key";
    process.env.LINQ_WEBHOOK_SECRET = "test-secret";
    const report = await checkHealth({ db: new MockMemoryDatabaseClient() });
    expect(report.ok).toBe(true);
    expect(report.components.database.ok).toBe(true);
    expect(report.components.queue.ok).toBe(true);
    expect(report.components.provider.ok).toBe(true);
    expect(report.gitSha).toBeDefined();
  });

  it("is not ok when provider env is missing", async () => {
    delete process.env.LINQ_API_KEY;
    delete process.env.LINQ_WEBHOOK_SECRET;
    const report = await checkHealth({ db: new MockMemoryDatabaseClient() });
    expect(report.ok).toBe(false);
    expect(report.components.provider.detail).toContain("LINQ_API_KEY");
  });

  it("is not ok when the database errors", async () => {
    process.env.LINQ_API_KEY = "test-key";
    process.env.LINQ_WEBHOOK_SECRET = "test-secret";
    const db = new MockMemoryDatabaseClient();
    db.count = async () => {
      throw new Error("connection refused");
    };
    const report = await checkHealth({ db });
    expect(report.ok).toBe(false);
    expect(report.components.database.ok).toBe(false);
  });

  it("surfaces dead letters in the queue detail without failing", async () => {
    process.env.LINQ_API_KEY = "test-key";
    process.env.LINQ_WEBHOOK_SECRET = "test-secret";
    const db = new MockMemoryDatabaseClient();
    await db.insert("outbox", {
      game_id: "00000000-0000-0000-0000-000000000001",
      chat_id: "chat",
      payload_json: {},
      idempotency_key: "k1",
      status: "dead"
    });
    const report = await checkHealth({ db });
    expect(report.components.queue.ok).toBe(true);
    expect(report.components.queue.detail).toContain("outbox=1");
  });

  it("returns rehearsal true when LINQ_REHEARSAL is exactly true", async () => {
    process.env.LINQ_REHEARSAL = "true";
    const report = await checkHealth({ db: new MockMemoryDatabaseClient() });
    expect(report.rehearsal).toBe(true);
  });

  it("returns rehearsal false when LINQ_REHEARSAL is unset", async () => {
    delete process.env.LINQ_REHEARSAL;
    const report = await checkHealth({ db: new MockMemoryDatabaseClient() });
    expect(report.rehearsal).toBe(false);
  });
});
