import { describe, expect, it } from "vitest";
import { outbox, outboxBackoffMs } from "./outbox";
import { MockMemoryDatabaseClient } from "../linq/testing/memory-db";

const GAME_ID = "00000000-0000-0000-0000-0000000000aa";

async function seedRow(db: MockMemoryDatabaseClient, key: string) {
  const result = await outbox.enqueue(
    {
      game_id: GAME_ID,
      chat_id: "chat-1",
      payload_json: { parts: [] },
      idempotency_key: key
    },
    db
  );
  if (result.outcome !== "queued") throw new Error("expected queued");
  return result.message;
}

describe("[MOCK] outbox backoff and dead-letter", () => {
  it("backoff grows exponentially and caps", () => {
    expect(outboxBackoffMs(1)).toBe(30_000);
    expect(outboxBackoffMs(2)).toBe(60_000);
    expect(outboxBackoffMs(30)).toBe(15 * 60_000);
  });

  it("a first failure requeues with a backed-off not_before, not a terminal failure", async () => {
    const db = new MockMemoryDatabaseClient();
    const row = await seedRow(db, "k1");
    const now = new Date("2026-12-01T00:00:00Z");
    const updated = await outbox.markFailed(row.id, db, { now });
    expect(updated?.status).toBe("queued");
    expect(updated?.attempts).toBe(1);
    expect(new Date(updated!.not_before).getTime()).toBe(now.getTime() + outboxBackoffMs(1));
    // Not due right now: the flush must not hot-loop a failing provider.
    const due = await outbox.listDue(now, 30, db);
    expect(due).toHaveLength(0);
  });

  it("dead-letters after the attempt cap", async () => {
    const db = new MockMemoryDatabaseClient();
    const row = await seedRow(db, "k2");
    const now = new Date("2026-12-01T00:00:00Z");
    for (let attempt = 0; attempt < 7; attempt += 1) {
      await outbox.markFailed(row.id, db, { now });
    }
    const final = await outbox.markFailed(row.id, db, { now });
    expect(final?.status).toBe("dead");
    expect(final?.attempts).toBe(8);
    // Dead rows never come due again.
    const farFuture = new Date(now.getTime() + 24 * 60 * 60_000);
    expect(await outbox.listDue(farFuture, 30, db)).toHaveLength(0);
  });

  it("permanent provider rejections dead-letter on the first failure", async () => {
    const db = new MockMemoryDatabaseClient();
    const row = await seedRow(db, "k3");
    const updated = await outbox.markFailed(row.id, db, { permanent: true });
    expect(updated?.status).toBe("dead");
    expect(updated?.attempts).toBe(1);
  });
});
