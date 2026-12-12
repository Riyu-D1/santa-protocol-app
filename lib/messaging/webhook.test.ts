import { describe, expect, it, vi } from "vitest";
import { games } from "../db";
import { MockMemoryDatabaseClient } from "../linq/testing/memory-db";
import { createFakeMessagingProvider } from "./fake";
import { handleMessagingWebhook } from "./webhook";

function fakeInbound(eventId: string, text = "JOIN TEST") {
  return JSON.stringify({
    event_id: eventId,
    message_id: `message-${eventId}`,
    chat_id: "dm-chat-1",
    from: "+15550000001",
    text
  });
}

describe("[MOCK] provider-neutral messaging webhook", () => {
  it("parses fake-provider inbound events and dedupes repeated delivery", async () => {
    const db = new MockMemoryDatabaseClient();
    await games.create({ code: "TEST", name: "MOCK webhook game", state: "OPEN" }, db);
    const provider = createFakeMessagingProvider({ env: {} });
    const outboundSend = vi.fn(async () => ({ status: "sent" as const, messageId: "outbound-1" }));
    const conductor = vi.fn(async () => undefined);
    const input = { rawBody: fakeInbound("event-1"), headers: new Headers() };

    const first = await handleMessagingWebhook(input, {
      provider,
      db,
      processInline: true,
      outboundSend,
      conductor,
      track: vi.fn()
    });
    const second = await handleMessagingWebhook(input, {
      provider,
      db,
      processInline: true,
      outboundSend,
      conductor,
      track: vi.fn()
    });

    expect(first.body).toMatchObject({ ok: true, provider: "fake", duplicate: false });
    expect(second.body).toMatchObject({ ok: true, duplicate: true });
    expect(await db.count("players")).toBe(1);
    expect(outboundSend).toHaveBeenCalledTimes(1);
    expect(conductor).toHaveBeenCalledTimes(1);
    expect(db.rows("webhook_events")[0]).toMatchObject({ event_id: "event-1", status: "processed" });
  });

  it("rejects bad fake webhook secrets before processing", async () => {
    const db = new MockMemoryDatabaseClient();
    const provider = createFakeMessagingProvider({ env: { FAKE_WEBHOOK_SECRET: "secret" } });

    const result = await handleMessagingWebhook(
      { rawBody: fakeInbound("event-secret"), headers: new Headers() },
      { provider, db, processInline: true, conductor: vi.fn(async () => undefined) }
    );

    expect(result.status).toBe(401);
    expect(result.body).toEqual({ ok: false, error: "bad_signature" });
    expect(await db.count("webhook_events")).toBe(0);
  });
});
