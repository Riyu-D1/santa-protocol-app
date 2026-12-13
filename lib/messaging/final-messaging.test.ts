import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createConsoleAdapter } from "./adapters/console";
import { createFakeAdapter } from "./adapters/fake";
import { createLinqAdapter } from "./adapters/linq";
import { createTwilioAdapter } from "./adapters/twilio";
import { twilioSignature } from "./adapters/twilio-signature";
import { inboundJobForEvent, runMessagingJobs } from "./jobs";
import { createDatabaseMessengerGuardian } from "./guardian";
import { createMessenger } from "./messenger";
import { broadcast, createOutboxJob, enqueueGroupCreate, flushOutbox } from "./outbox";
import { createFinalMessagingProvider, finalMessagingProviderName } from "./registry";
import { FakeDatabaseClient } from "../db/fake";
import { createDatabaseMessagingStore } from "./store";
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
    expect(finalMessagingProviderName({ NODE_ENV: "development" })).toBe("console");
    expect(() => finalMessagingProviderName({ NODE_ENV: "production" })).toThrow("MESSAGING_PROVIDER");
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
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe("idem-1");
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
    expect(Date.parse(delayed?.nextAttemptAt ?? "")).toBeGreaterThanOrEqual(Date.parse("2026-12-12T12:00:04Z"));
  });

  it("does not allow same-recipient sends closer than two seconds across window boundaries", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter();
    store.seedOutboxJob(outboxJob("boundary-1"));
    const first = await flushOutbox({
      store,
      providers: { default: provider },
      now: () => new Date("2026-12-12T12:00:01.999Z"),
      limit: 1
    });
    expect(first.sent).toBe(1);

    store.seedOutboxJob(outboxJob("boundary-2"));
    const second = await flushOutbox({
      store,
      providers: { default: provider },
      now: () => new Date("2026-12-12T12:00:02.100Z"),
      limit: 1
    });

    expect(second.sent).toBe(0);
    expect(second.retried).toBe(1);
    const delayed = [...store.outboxJobs.values()].find((job) => job.idempotencyKey === "boundary-2");
    expect(Date.parse(delayed?.nextAttemptAt ?? "")).toBeGreaterThanOrEqual(Date.parse("2026-12-12T12:00:04Z"));
  });


  it("runs the Guardian before enqueueing and stores rewritten text only", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter();
    const messenger = createMessenger(provider, store, {
      guardian: async () => ({ verdict: "allow", text: "rewritten safe text" })
    });

    await expect(messenger.dm({
      gameId: "game-1",
      to: "+15550000001",
      text: "unsafe original",
      idempotencyKey: "guardian-key"
    })).resolves.toBe("inserted");

    expect([...store.outboxJobs.values()][0].text).toBe("rewritten safe text");

    const blockedMessenger = createMessenger(provider, store, {
      guardian: async () => ({ verdict: "blocked", reason: "test block" })
    });
    await expect(blockedMessenger.dm({
      gameId: "game-1",
      to: "+15550000001",
      text: "secret leak",
      idempotencyKey: "blocked-key"
    })).resolves.toBe("blocked");
    expect([...store.outboxJobs.values()].some((job) => job.idempotencyKey === "blocked-key")).toBe(false);
  });


  it("uses games.group_ref as the native group destination when provider groups exist", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter({ groups: true });

    const results = await broadcast(store, provider, {
      gameId: "game-1",
      groupRef: "provider-group-ref-1",
      recipients: [{ handle: "+15550000001" }],
      text: "Names are drawn",
      idempotencyKey: "group-broadcast",
      guardian: async () => ({ verdict: "allow", text: "Names are drawn" })
    });

    expect(results).toEqual(["inserted"]);
    expect([...store.outboxJobs.values()][0]).toMatchObject({
      targetType: "group",
      destination: "provider-group-ref-1",
      idempotencyKey: "group-broadcast"
    });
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

  it("durable group creation is deferred to the outbox and records the group reference", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter();

    expect(await enqueueGroupCreate(store, provider, {
      gameId: "game-1",
      title: "Secret Santa TEST",
      recipients: [{ handle: "+15550000001" }, { handle: "+15550000002" }],
      openingText: "The names are drawn",
      idempotencyKey: "group-create-1"
    }, new Date("2026-12-12T12:00:00Z"))).toBe("inserted");
    expect(await enqueueGroupCreate(store, provider, {
      gameId: "game-1",
      title: "Secret Santa TEST",
      recipients: [{ handle: "+15550000001" }, { handle: "+15550000002" }],
      openingText: "The names are drawn",
      idempotencyKey: "group-create-1"
    }, new Date("2026-12-12T12:00:00Z"))).toBe("duplicate");
    expect(provider.sent).toHaveLength(0);

    const result = await flushOutbox({ store, providers: { default: provider }, now: () => new Date("2026-12-12T12:00:00Z") });

    expect(result).toMatchObject({ sent: 1, dead: 0 });
    expect(provider.sent).toHaveLength(1);
    expect(provider.sent[0]).toMatchObject({ kind: "group", groupRef: "fake-group:game-1", idempotencyKey: "group-create-1" });
    expect(store.gameGroupRefs.get("game-1")).toBe("fake-group:game-1");
  });

  it("falls back to durable fan-out if native group creation dead-letters", async () => {
    const store = new MemoryMessagingStore();
    const failing = {
      ...createFakeAdapter(),
      createGroup: vi.fn(async () => {
        throw new Error("provider cannot create group");
      })
    } satisfies MessagingProvider;
    const now = new Date("2026-12-12T12:00:00Z");
    await enqueueGroupCreate(store, failing, {
      gameId: "game-1",
      title: "Secret Santa TEST",
      recipients: [{ handle: "+15550000001" }, { handle: "+15550000002" }],
      openingText: "The names are drawn",
      idempotencyKey: "group-create-fallback"
    }, now);
    const queued = [...store.outboxJobs.values()][0];
    store.outboxJobs.set(queued.id, { ...queued, attempts: 7 });

    const result = await flushOutbox({ store, providers: { default: failing }, now: () => now });

    expect(result.dead).toBe(1);
    const fallback = [...store.outboxJobs.values()].filter((job) => job.idempotencyKey.includes(":fallback:"));
    expect(fallback).toHaveLength(2);
    expect(fallback.every((job) => job.targetType === "direct" && job.status === "queued")).toBe(true);
  });

  it("suppresses ordinary direct sends when the recipient opted out before delivery", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter();
    const job = outboxJob("ordinary-after-stop");
    store.seedOutboxJob(job);
    store.optedOut.add(job.recipientHandle ?? "");

    const result = await flushOutbox({ store, providers: { default: provider }, now: () => new Date("2026-12-12T12:00:00Z") });

    expect(result).toMatchObject({ sent: 0, suppressed: 1 });
    expect(provider.sent).toHaveLength(0);
  });

  it("allows one system compliance confirmation through suppression", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter();
    const job = { ...outboxJob("stop-confirmation"), system: true };
    store.seedOutboxJob(job);
    store.optedOut.add(job.recipientHandle ?? "");

    const result = await flushOutbox({ store, providers: { default: provider }, now: () => new Date("2026-12-12T12:00:00Z") });

    expect(result).toMatchObject({ sent: 1, suppressed: 0 });
    expect(provider.sent).toHaveLength(1);
  });
});


describe("WS-A database-backed messaging store", () => {
  it("fails closed when the opt-out lookup itself fails", async () => {
    const db = new FakeDatabaseClient();
    db.selectOneBy = async () => {
      throw new Error("database unavailable");
    };
    const store = createDatabaseMessagingStore(db);
    await expect(store.isOptedOut("+15550000001")).rejects.toThrow("database unavailable");
  });


  it("allows static no-game compliance text while blocking embedded foreign numbers", async () => {
    const guardian = createDatabaseMessengerGuardian({ db: new FakeDatabaseClient() });
    await expect(guardian({
      targetType: "direct",
      destination: "+15550000001",
      text: "You've been opted out and won't get any more messages from Santa Protocol. Reply START any time to opt back in.",
      recipientHandles: ["+15550000001"]
    })).resolves.toMatchObject({ verdict: "allow" });
    await expect(guardian({
      targetType: "direct",
      destination: "+15550000001",
      text: "Call +15550000009 for help",
      recipientHandles: ["+15550000001"]
    })).resolves.toMatchObject({ verdict: "blocked" });
  });

  it("maps the real WS-A outbox schema and refuses to re-claim future retries", async () => {
    const store = createDatabaseMessagingStore(new FakeDatabaseClient());
    const now = new Date("2026-12-12T12:00:00Z");
    const job = {
      ...outboxJob("database-key"),
      gameId: "11111111-1111-1111-1111-111111111111"
    };

    expect(await store.insertOutbox(job)).toBe("inserted");
    expect(await store.insertOutbox(job)).toBe("duplicate");
    const due = await store.listDueOutbox(now, 10);
    expect(due[0]).toMatchObject({
      id: job.id,
      targetType: "direct",
      destination: "+15550000001",
      text: "hello",
      status: "queued"
    });

    const groupCreate = {
      ...job,
      id: "22222222-2222-4222-8222-222222222222",
      idempotencyKey: "database-group-create-key",
      targetType: "group_create" as const,
      destination: "game:11111111-1111-1111-1111-111111111111",
      recipientHandles: ["+15550000002"],
      groupTitle: "Secret Santa"
    };
    expect(await store.insertOutbox(groupCreate)).toBe("inserted");
    expect((await store.listDueOutbox(now, 10)).find((row) => row.id === groupCreate.id)).toMatchObject({
      targetType: "group_create",
      recipientHandles: ["+15550000002"],
      groupTitle: "Secret Santa"
    });

    const claimed = await store.claimOutbox(job.id, now);
    expect(claimed?.status).toBe("sending");
    const future = new Date("2026-12-12T12:05:00Z");
    await store.retryOutbox(job.id, "rate_limited", future, false);
    expect(await store.claimOutbox(job.id, now)).toBeNull();
    expect((await store.claimOutbox(job.id, future))?.status).toBe("sending");

    await store.suppressOutbox(job.id, "recipient_opted_out");
    await store.suppressOutbox(groupCreate.id, "test_done");
    expect((await store.listDueOutbox(future, 10))).toHaveLength(0);
  });

  it("maps inbound jobs onto WS-A payload_json/status values atomically", async () => {
    const store = createDatabaseMessagingStore(new FakeDatabaseClient());
    const now = new Date("2026-12-12T12:00:00Z");
    const job = inboundJobForEvent({
      type: "message.received",
      provider: "fake",
      providerEventId: "event-1",
      providerMessageId: "message-1",
      group: false,
      senderHandle: "+15550000001",
      text: "JOIN",
      media: []
    }, 0, now);

    expect(await store.insertInboundJob(job)).toBe("inserted");
    expect(await store.insertInboundJob(job)).toBe("duplicate");
    const claimed = await store.claimInboundJob(job.id, now);
    expect(claimed).toMatchObject({ status: "processing", providerEventId: "event-1" });
    await store.completeInboundJob(job.id);
    expect(await store.listDueInboundJobs(now, 10)).toEqual([]);
  });

  it("does not claim legacy pre-WS-B outbox payload rows", async () => {
    const db = new FakeDatabaseClient();
    const store = createDatabaseMessagingStore(db);
    const now = new Date("2026-12-12T12:00:00Z");
    await db.insert("outbox", {
      id: randomUUID(),
      game_id: randomUUID(),
      chat_id: "legacy-chat",
      payload_json: { parts: [{ type: "text", value: "legacy" }], agent: "conductor" },
      not_before: now.toISOString(),
      next_attempt_at: now.toISOString(),
      status: "queued",
      attempts: 0,
      idempotency_key: "legacy-owned-row",
      created_at: now.toISOString(),
      updated_at: now.toISOString()
    });

    expect(await store.listDueOutbox(new Date("2026-12-12T12:00:01Z"), 10)).toEqual([]);
  });

  it("uses WS-A send_windows counters without consuming extra quota after the cap", async () => {
    const db = new FakeDatabaseClient();
    const store = createDatabaseMessagingStore(db);
    const start = new Date("2026-12-12T12:00:00Z");

    expect(await store.incrementWindow("provider:minute:fake", start, 2)).toBe(1);
    expect(await store.incrementWindow("provider:minute:fake", start, 2)).toBe(2);
    expect(await store.incrementWindow("provider:minute:fake", start, 2)).toBe(3);
    expect(await store.incrementWindow("provider:minute:fake", start, 2)).toBe(3);
    const rows = await db.selectMany("send_windows", {});
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ scope: "provider", key: "minute:fake", count: 2 });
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



  it("dedupes provider redelivery of the same message under a new event id", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter();
    const firstBody = JSON.stringify({ event_id: "first-event", message_id: "same-message", sender: "+15550000001", text: "JOIN" });
    const retryBody = JSON.stringify({ event_id: "retry-event", message_id: "same-message", sender: "+15550000001", text: "JOIN" });

    const first = await handleProviderWebhook(provider, store, { rawBody: firstBody, headers: new Headers() });
    const retry = await handleProviderWebhook(provider, store, { rawBody: retryBody, headers: new Headers() });

    expect(first.acceptedEvents).toBe(1);
    expect(retry.acceptedEvents).toBe(0);
    expect(store.inboundJobs.size).toBe(1);
  });

  it("rebuilds a missing inbound job when a duplicate webhook claim crashed mid-intake", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter();
    const body = JSON.stringify({ event_id: "event-crash", message_id: "message-crash", sender: "+15550000001", text: "JOIN" });
    await store.claimWebhookEvent({ eventId: "event-crash", messageId: "message-crash", type: "message.received" });

    const result = await handleProviderWebhook(provider, store, { rawBody: body, headers: new Headers() });

    expect(result.acceptedEvents).toBe(1);
    expect(store.inboundJobs.size).toBe(1);
  });

  it("recovers stale atomic claims back into the due queue", async () => {
    const store = new MemoryMessagingStore();
    const now = new Date();
    await store.insertOutbox({
      id: "stuck-1",
      targetType: "direct",
      destination: "+15550000001",
      recipientHandle: "+15550000001",
      text: "hello",
      provider: "fake",
      idempotencyKey: "stuck-key",
      status: "queued",
      attempts: 0,
      nextAttemptAt: now.toISOString(),
      replyingToRecipient: false,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString()
    });
    const claimed = await store.claimOutbox("stuck-1", now);
    expect(claimed?.status).toBe("sending");
    store.outboxJobs.get("stuck-1")!.updatedAt = new Date(now.getTime() - 3 * 60_000).toISOString();

    const counts = await runMessagingJobs({
      store,
      provider: createFakeAdapter(),
      now: () => now,
      processInbound: async () => undefined
    });

    expect(counts.outboxRecovered).toBe(1);
    expect(counts.outboxSent).toBe(1);
    expect(store.outboxJobs.get("stuck-1")?.status).toBe("sent");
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
