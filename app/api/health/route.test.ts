import { afterEach, describe, expect, it } from "vitest";
import { checkHealth } from "@/lib/health";
import { MockMemoryDatabaseClient } from "@/lib/linq/testing/memory-db";

const originalRehearsal = process.env.LINQ_REHEARSAL;
const originalLinqKey = process.env.LINQ_API_KEY;
const originalWebhookSecret = process.env.LINQ_WEBHOOK_SECRET;
const originalFromNumber = process.env.LINQ_FROM_NUMBER;
const originalProvider = process.env.MESSAGING_PROVIDER;

afterEach(() => {
  for (const [key, value] of [
    ["LINQ_REHEARSAL", originalRehearsal],
    ["LINQ_API_KEY", originalLinqKey],
    ["LINQ_WEBHOOK_SECRET", originalWebhookSecret],
    ["LINQ_FROM_NUMBER", originalFromNumber],
    ["MESSAGING_PROVIDER", originalProvider]
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("checkHealth", () => {
  it("reports ok with a working database and configured provider", async () => {
    process.env.MESSAGING_PROVIDER = "linq";
    process.env.LINQ_API_KEY = "test-key";
    process.env.LINQ_WEBHOOK_SECRET = "test-secret";
    process.env.LINQ_FROM_NUMBER = "+15550001000";
    const report = await checkHealth({ db: new MockMemoryDatabaseClient() });
    expect(report.ok).toBe(true);
    expect(report.components.database.ok).toBe(true);
    expect(report.components.queue.ok).toBe(true);
    expect(report.components.provider.ok).toBe(true);
    expect(report.gitSha).toBeDefined();
  });

  it("uses console as the explicit no-vendor development fallback", async () => {
    delete process.env.MESSAGING_PROVIDER;
    delete process.env.LINQ_API_KEY;
    delete process.env.LINQ_WEBHOOK_SECRET;
    const report = await checkHealth({ db: new MockMemoryDatabaseClient() });
    expect(report.components.provider.ok).toBe(true);
    expect(report.components.provider.detail).toBe("console");
  });

  it("is not ok when the selected provider env is missing", async () => {
    process.env.MESSAGING_PROVIDER = "linq";
    delete process.env.LINQ_API_KEY;
    delete process.env.LINQ_WEBHOOK_SECRET;
    const report = await checkHealth({ db: new MockMemoryDatabaseClient() });
    expect(report.ok).toBe(false);
    expect(report.components.provider.detail).toBe("linq_not_configured");
    expect(report.components.provider.detail).not.toContain("LINQ_API_KEY");
  });

  it("is not ok when the database errors", async () => {
    process.env.MESSAGING_PROVIDER = "linq";
    process.env.LINQ_API_KEY = "test-key";
    process.env.LINQ_WEBHOOK_SECRET = "test-secret";
    process.env.LINQ_FROM_NUMBER = "+15550001000";
    const db = new MockMemoryDatabaseClient();
    db.count = async () => {
      throw new Error("connection refused");
    };
    const report = await checkHealth({ db });
    expect(report.ok).toBe(false);
    expect(report.components.database.ok).toBe(false);
  });

  it("surfaces dead letters in the queue detail without failing", async () => {
    process.env.MESSAGING_PROVIDER = "linq";
    process.env.LINQ_API_KEY = "test-key";
    process.env.LINQ_WEBHOOK_SECRET = "test-secret";
    process.env.LINQ_FROM_NUMBER = "+15550001000";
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

  it("treats the fake provider as configured rehearsal mode", async () => {
    process.env.MESSAGING_PROVIDER = "fake";
    delete process.env.LINQ_API_KEY;
    delete process.env.LINQ_WEBHOOK_SECRET;
    const report = await checkHealth({ db: new MockMemoryDatabaseClient() });
    expect(report.components.provider.ok).toBe(true);
    expect(report.rehearsal).toBe(true);
  });

  it("does not treat an unset non-fake provider as rehearsal mode", async () => {
    delete process.env.MESSAGING_PROVIDER;
    delete process.env.LINQ_REHEARSAL;
    const report = await checkHealth({ db: new MockMemoryDatabaseClient() });
    expect(report.rehearsal).toBe(false);
  });
});
