import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createConsoleAdapter } from "./adapters/console";
import { createFakeAdapter } from "./adapters/fake";
import { createLinqAdapter } from "./adapters/linq";
import { createTwilioAdapter } from "./adapters/twilio";
import { twilioSignature } from "./adapters/twilio-signature";
import { inboundJobForEvent, runMessagingJobs } from "./jobs";
import { broadcast, createOutboxJob, flushOutbox } from "./outbox";
import { createFinalMessagingProvider, finalMessagingProviderName } from "./registry";
import { MemoryMessagingStore } from "./testing/memory-store";
import { normaliseHandle, type InboundEvent, type MessagingProvider } from "./types";
import { handleProviderWebhook } from "./webhook-final";
import { signLinqWebhookBodyForTest } from "../linq/signature";

function outboxJob(idempotencyKey: string, to = "+15550000001") {
  return createOutboxJob({
    gameId: "game-1",
    to,
    text: "hello",
    idempotencyKey,
    provider: "fake"
  }, new Date("2026-12-12T12:00:00Z"));
}

describe("final messaging provider boundary", () => {
  it("normalises phone and email handles and exposes exact capabilities", () => {
    expect(normaliseHandle(" +1 (555) 000-0001 ")).toBe("+15550000001");
    expect(normaliseHandle("USER@Example.COM")).toBe("user@example.com");
    const fake = createFakeAdapter();
    expect(fake.capabilities).toMatchObject({ groups: true, polls: true, perMinuteLimit: 1000 });
    expect(createConsoleAdapter().capabilities.groups).toBe(false);
    expect(finalMessagingProviderName({ MESSAGING_PROVIDER: "console" })).toBe("console");
    expect(createFinalMessagingProvider("console").name).toBe("console");
  });

  it("sends Twilio SMS through the documented Messages API shape", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ sid: "SM123" }), { status: 201 })) as unknown as typeof fetch;
    const provider = createTwilioAdapter({
      env: { TWILIO_ACCOUNT_SID: "AC-test", TWILIO_AUTH_TOKEN: "token", TWILIO_FROM_NUMBER: "+15550001000" },
      fetchImpl
    });

    await provider.sendText("+1 (555) 000-0001", "hello", "idem-1");

    const [url, init] = vi.mocked(fetchImpl).mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.twilio.com/2010-04-01/Accounts/AC-test/Messages.json");
    const body = new URLSearchParams(String(init.body));
    expect(body.get("To")).toBe("+15550000001");
    expect(body.get("From")).toBe("+15550001000");
    expect(body.get("Body")).toBe("hello");
    expect((init.headers as Record<string, string>)["X-Twilio-Idempotency-Key"]).toBe("idem-1");
  });

  it("verifies and normalises a form-encoded Twilio inbound fixture", async () => {
    const authToken = "twilio-test-token";
    const url = "https://santa.example.com/api/webhooks/twilio";
    const rawBody = readFileSync("lib/messaging/fixtures/twilio-inbound.form", "utf8").trim();
    const params = new URLSearchParams(rawBody);
    const provider = createTwilioAdapter({ env: { TWILIO_AUTH_TOKEN: authToken } });
    const events = await provider.verifyWebhook(rawBody, new Headers({ "x-twilio-signature": twilioSignature(authToken, url, params) }), url);

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "message.received",
      provider: "twilio",
      providerEventId: "SM-inbound",
      senderHandle: "+15550000001",
      recipientHandle: "+15550001000",
      text: "JOIN",
      group: false
    });
    expect(events[0].media[0]).toMatchObject({ kind: "image", mime: "image/jpeg" });
  });


  it("calls the documented Linq add-participant endpoint", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
    const provider = createLinqAdapter({
      env: { LINQ_API_KEY: "linq-test", LINQ_API_BASE: "https://linq.example.test/api/partner/v3" },
      fetchImpl
    });

    await provider.addToGroup?.("chat-1", "+1 (555) 000-0002", "add-1");

    const [url, init] = vi.mocked(fetchImpl).mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://linq.example.test/api/partner/v3/chats/chat-1/participants");
    expect(String(init.body)).toBe(JSON.stringify({ handle: "+15550000002" }));
    expect((init.headers as Record<string, string>)["X-Idempotency-Key"]).toBe("add-1");
  });

  it("verifies and normalises a Linq inbound fixture", async () => {
    const secret = Buffer.from("test-secret").toString("base64");
    const rawBody = readFileSync("lib/messaging/fixtures/linq-inbound.json", "utf8");
    const timestamp = Math.floor(Date.now() / 1000);
    const provider = createLinqAdapter({ env: { LINQ_WEBHOOK_SECRET: secret } });
    const events = await provider.verifyWebhook(rawBody, new Headers({
      "webhook-id": "event-1",
      "webhook-timestamp": String(timestamp),
      "webhook-signature": signLinqWebhookBodyForTest(rawBody, "event-1", timestamp, secret)
    }));

    expect(events[0]).toMatchObject({
      provider: "linq",
      providerEventId: "event-1",
      providerMessageId: "message-1",
      senderHandle: "+15550000001",
      text: "JOIN",
      group: false
    });
  });
});

describe("durable messaging outbox", () => {
  it("claims atomically under parallel flushers and never sends an idempotency key twice", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter();
    for (let index = 0; index < 8; index += 1) store.seedOutboxJob(outboxJob(`parallel-${index}`, `+1555000000${index}`));

    const [left, right] = await Promise.all([
      flushOutbox({ store, providers: { default: provider }, now: () => new Date("2026-12-12T12:00:00Z"), limit: 8 }),
      flushOutbox({ store, providers: { default: provider }, now: () => new Date("2026-12-12T12:00:00Z"), limit: 8 })
    ]);

    expect(left.sent + right.sent).toBe(8);
    expect(provider.sent).toHaveLength(8);
    expect(new Set(provider.sent.map((message) => message.idempotencyKey)).size).toBe(8);
    expect([...store.outboxJobs.values()].every((job) => job.status === "sent")).toBe(true);
  });

  it("backs off provider failures and dead-letters on the eighth attempt", async () => {
    const store = new MemoryMessagingStore();
    const failing: MessagingProvider = {
      ...createFakeAdapter(),
      sendText: vi.fn(async () => {
        throw new Error("provider unavailable");
      })
    };
    const job = { ...outboxJob("dead-key"), attempts: 7 };
    store.seedOutboxJob(job);

    const result = await flushOutbox({ store, providers: { default: failing }, now: () => new Date("2026-12-12T12:00:00Z") });

    expect(result).toMatchObject({ claimed: 1, dead: 1, sent: 0 });
    expect(store.outboxJobs.get(job.id)).toMatchObject({ status: "dead", attempts: 8 });
  });

  it("delays same-recipient bursts instead of dropping them", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter();
    store.seedOutboxJob(outboxJob("burst-1"));
    store.seedOutboxJob(outboxJob("burst-2"));

    const result = await flushOutbox({ store, providers: { default: provider }, now: () => new Date("2026-12-12T12:00:00Z"), limit: 2 });

    expect(result.sent).toBe(1);
    expect(result.retried).toBe(1);
    expect(provider.sent).toHaveLength(1);
    const delayed = [...store.outboxJobs.values()].find((job) => job.idempotencyKey === "burst-2");
    expect(delayed?.status).toBe("queued");
    expect(Date.parse(delayed?.nextAttemptAt ?? "")).toBeGreaterThan(Date.parse("2026-12-12T12:00:00Z"));
  });

  it("broadcast fans out portable direct texts when native groups are unavailable", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter({ groups: false });
    const results = await broadcast(store, provider, {
      gameId: "game-1",
      recipients: [{ handle: "+15550000001" }, { handle: "+15550000002" }],
      excludeHandles: ["+15550000001"],
      text: "Names are drawn",
      idempotencyKey: "draw-broadcast"
    });

    expect(results).toEqual(["inserted"]);
    const jobs = [...store.outboxJobs.values()];
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ targetType: "direct", destination: "+15550000002", idempotencyKey: "draw-broadcast:fanout:0" });
  });
});

describe("fast-ack webhooks and job runner", () => {
  const inbound: InboundEvent = {
    type: "message.received",
    provider: "fake",
    providerEventId: "event-1",
    providerMessageId: "message-1",
    group: false,
    senderHandle: "+15550000001",
    text: "JOIN",
    media: []
  };

  it("stores inbound jobs without processing them on the webhook path and dedupes retries", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter();
    const body = JSON.stringify({ event_id: "event-1", message_id: "message-1", sender: "+15550000001", text: "JOIN" });

    const first = await handleProviderWebhook(provider, store, { rawBody: body, headers: new Headers() });
    const second = await handleProviderWebhook(provider, store, { rawBody: body, headers: new Headers() });

    expect(first).toMatchObject({ status: 200, acceptedEvents: 1 });
    expect(second.acceptedEvents).toBe(0);
    expect(store.inboundJobs.size).toBe(1);
    expect([...store.inboundJobs.values()][0].status).toBe("queued");
  });

  it("processes inbound jobs through the registered engine hook and flushes outbox work", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter();
    store.seedInboundJob(inboundJobForEvent(inbound, 0, new Date("2026-12-12T12:00:00Z")));
    store.seedOutboxJob(outboxJob("job-outbox"));
    const processInbound = vi.fn(async () => {
      await store.insertOutbox(outboxJob("engine-reply"));
    });

    const counts = await runMessagingJobs({
      store,
      provider,
      processInbound,
      now: () => new Date("2026-12-12T12:00:00Z"),
      batchSize: 10
    });

    expect(processInbound).toHaveBeenCalledOnce();
    expect(counts.inboundProcessed).toBe(1);
    expect(counts.outboxSent).toBeGreaterThanOrEqual(1);
    expect([...store.inboundJobs.values()][0].status).toBe("processed");
  });
});
