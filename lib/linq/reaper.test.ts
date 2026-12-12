import { describe, expect, it, vi } from "vitest";
import { webhookEvents } from "../db";
import { MockMemoryDatabaseClient } from "./testing/memory-db";
import { reprocessStaleWebhookEvents } from "./reaper";

vi.mock("./processor", async (importOriginal) => {
  const original = await importOriginal<typeof import("./processor")>();
  return {
    ...original,
    processWebhookPayload: vi.fn(async () => ({ ai: [] }))
  };
});

import { processWebhookPayload } from "./processor";

async function seedEvent(
  db: MockMemoryDatabaseClient,
  overrides: { status?: string; received_at?: string; attempts?: number; payload?: Record<string, unknown> | null } = {}
) {
  await webhookEvents.claim(
    {
      eventId: `evt-${db.rows("webhook_events").length}`,
      type: "message.received",
      payload: overrides.payload === undefined ? { event_type: "message.received" } : overrides.payload
    },
    db
  );
  const id = db.rows("webhook_events").at(-1)!.event_id as string;
  if (overrides.status || overrides.received_at || overrides.attempts !== undefined) {
    await db.updateByColumn("webhook_events", "event_id", id, {
      ...(overrides.status ? { status: overrides.status } : {}),
      ...(overrides.received_at ? { received_at: overrides.received_at } : {}),
      ...(overrides.attempts !== undefined ? { attempts: overrides.attempts } : {})
    });
  }
  return id;
}

describe("[MOCK] webhook reaper", () => {
  it("reprocesses events stuck in received past the stale threshold", async () => {
    const db = new MockMemoryDatabaseClient();
    const old = new Date(Date.now() - 10 * 60_000).toISOString();
    await seedEvent(db, { received_at: old });
    const result = await reprocessStaleWebhookEvents({ db });
    expect(result.reprocessed).toBe(1);
    expect(processWebhookPayload).toHaveBeenCalled();
    expect(db.rows("webhook_events")[0].status).toBe("processed");
  });

  it("leaves fresh events alone", async () => {
    const db = new MockMemoryDatabaseClient();
    await seedEvent(db);
    const result = await reprocessStaleWebhookEvents({ db });
    expect(result.reprocessed).toBe(0);
  });

  it("gives up after the attempt cap", async () => {
    const db = new MockMemoryDatabaseClient();
    const old = new Date(Date.now() - 10 * 60_000).toISOString();
    await seedEvent(db, { status: "failed", received_at: old, attempts: 5 });
    const result = await reprocessStaleWebhookEvents({ db });
    expect(result.reprocessed).toBe(0);
  });

  it("marks events failed again when reprocessing throws", async () => {
    const db = new MockMemoryDatabaseClient();
    const old = new Date(Date.now() - 10 * 60_000).toISOString();
    await seedEvent(db, { received_at: old });
    vi.mocked(processWebhookPayload).mockRejectedValueOnce(new Error("still broken"));
    const result = await reprocessStaleWebhookEvents({ db });
    expect(result.failed).toBe(1);
    expect(db.rows("webhook_events")[0].status).toBe("failed");
    expect(db.rows("webhook_events")[0].attempts).toBe(1);
  });

  it("ignores processed events entirely (replay safety)", async () => {
    const db = new MockMemoryDatabaseClient();
    const old = new Date(Date.now() - 10 * 60_000).toISOString();
    await seedEvent(db, { status: "processed", received_at: old });
    const result = await reprocessStaleWebhookEvents({ db });
    expect(result.reprocessed).toBe(0);
    expect(processWebhookPayload).not.toHaveBeenCalled();
  });
});
