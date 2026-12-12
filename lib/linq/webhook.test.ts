import { describe, expect, it, vi } from "vitest";
import { games, players, polls } from "../db";
import type { InternalEvent, OutboundIntent } from "../types";
import { signLinqWebhookBodyForTest } from "./signature";
import { MockMemoryDatabaseClient } from "./testing/memory-db";
import { handleLinqWebhook } from "./webhook";

const keyBytes = Buffer.from("santa-protocol-webhook-test-key");
const secret = `whsec_${keyBytes.toString("base64")}`;

function inboundJoinPayload(eventId: string) {
  return {
    api_version: "v3",
    webhook_version: "2026-02-03",
    event_type: "message.received",
    event_id: eventId,
    created_at: new Date().toISOString(),
    trace_id: "trace",
    partner_id: "partner",
    data: {
      chat: { id: "dm-chat-1", is_group: false },
      id: "linq-message-1",
      direction: "inbound",
      sender_handle: { handle: "+15550000001" },
      parts: [{ type: "text", value: "JOIN TEST" }],
      service: "iMessage"
    }
  };
}

function signedHeaders(rawBody: string, eventId: string, timestamp = Math.floor(Date.now() / 1000)): Headers {
  return new Headers({
    "webhook-id": eventId,
    "webhook-timestamp": String(timestamp),
    "webhook-signature": signLinqWebhookBodyForTest(rawBody, eventId, timestamp, secret)
  });
}

describe("[MOCK] POST /api/linq/webhook processing", () => {
  it("delivers the same webhook twice with one action, one reply and two 200 responses", async () => {
    const db = new MockMemoryDatabaseClient();
    await games.create({ code: "TEST", name: "MOCK webhook game", state: "OPEN" }, db);
    const payload = inboundJoinPayload("evt-join-1");
    const rawBody = JSON.stringify(payload);
    const headers = signedHeaders(rawBody, "evt-join-1");
    const outboundSend = vi.fn(async () => ({ status: "sent" as const, messageId: "outbound-1" }));
    const conductorEvents: InternalEvent[] = [];
    const track = vi.fn();

    const deps = {
      secret,
      db,
      processInline: true,
      outboundSend,
      track,
      conductor: async (event: InternalEvent) => {
        conductorEvents.push(event);
      }
    };
    const first = await handleLinqWebhook(rawBody, headers, deps);
    const second = await handleLinqWebhook(rawBody, headers, deps);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ duplicate: true });
    expect(await db.count("players")).toBe(1);
    expect(await db.count("webhook_events")).toBe(1);
    expect(outboundSend).toHaveBeenCalledTimes(1);
    expect(conductorEvents).toEqual([
      {
        type: "player.joined",
        game_id: expect.any(String),
        player_id: expect.any(String)
      }
    ]);
    expect(track).toHaveBeenCalledTimes(1);
    expect(db.rows("webhook_events")[0]).toMatchObject({ status: "processed" });
    expect(db.rows("messages")).toHaveLength(1);
  });

  it("dedupes a repeated Linq message id even when the webhook event id changes", async () => {
    const db = new MockMemoryDatabaseClient();
    await games.create({ code: "TEST", name: "MOCK webhook game", state: "OPEN" }, db);
    const outboundSend = vi.fn(async () => ({ status: "sent" as const, messageId: "outbound-1" }));
    const deps = {
      secret,
      db,
      processInline: true,
      outboundSend,
      track: vi.fn(),
      conductor: vi.fn(async () => undefined)
    };

    const firstPayload = inboundJoinPayload("evt-join-1");
    const firstBody = JSON.stringify(firstPayload);
    const secondPayload = inboundJoinPayload("evt-join-2");
    const secondBody = JSON.stringify(secondPayload);

    const first = await handleLinqWebhook(firstBody, signedHeaders(firstBody, "evt-join-1"), deps);
    const second = await handleLinqWebhook(secondBody, signedHeaders(secondBody, "evt-join-2"), deps);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ duplicate: true });
    expect(await db.count("players")).toBe(1);
    expect(outboundSend).toHaveBeenCalledTimes(1);
  });

  it("does not track seeded or mock players", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "TEST", name: "MOCK webhook game", state: "OPEN" }, db);
    await players.create(
      {
        game_id: game.id,
        handle: "+15550000001",
        display_name: "MOCK Seed",
        dm_chat_id: "dm-chat-1",
        state: "CONSENTED",
        is_outside_user: false,
        joined_via: "manual"
      },
      db
    );
    const payload = inboundJoinPayload("evt-seeded-1");
    payload.data.parts = [{ type: "text", value: "hello" }];
    const rawBody = JSON.stringify(payload);
    const track = vi.fn();

    const result = await handleLinqWebhook(rawBody, signedHeaders(rawBody, "evt-seeded-1"), {
      secret,
      db,
      processInline: true,
      track,
      conductor: vi.fn(async () => undefined),
      outboundSend: vi.fn(async () => ({ status: "sent" as const }))
    });

    expect(result.status).toBe(200);
    expect(track).not.toHaveBeenCalled();
  });


  it("does not track inbound messages when DEMO_MODE is enabled", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "TEST", name: "Webhook game", state: "OPEN" }, db);
    await players.create(
      {
        game_id: game.id,
        handle: "+15550000001",
        display_name: "Player One",
        dm_chat_id: "dm-chat-1",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    const payload = inboundJoinPayload("evt-demo-track-1");
    payload.data.parts = [{ type: "text", value: "hello" }];
    const rawBody = JSON.stringify(payload);
    const track = vi.fn();

    const result = await handleLinqWebhook(rawBody, signedHeaders(rawBody, "evt-demo-track-1"), {
      secret,
      db,
      processInline: true,
      demoMode: true,
      track,
      conductor: vi.fn(async () => undefined),
      outboundSend: vi.fn(async () => ({ status: "sent" as const }))
    });

    expect(result.status).toBe(200);
    expect(track).not.toHaveBeenCalled();
  });

  it("returns Nebius hot-path telemetry in webhook JSON for generated replies", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "TEST", name: "MOCK webhook game", state: "OPEN", group_chat_id: "group-chat-1" },
      db
    );
    const player = await players.create(
      {
        game_id: game.id,
        handle: "+15550000001",
        display_name: "Mock Player",
        dm_chat_id: "dm-chat-1",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    const payload = inboundJoinPayload("evt-hot-1");
    payload.data.chat = { id: "group-chat-1", is_group: true };
    payload.data.parts = [{ type: "text", value: "When does the poll close?" }];
    const rawBody = JSON.stringify(payload);
    const telemetry = {
      provider: "nebius" as const,
      model: "mock-nebius-model",
      latencyMs: 380,
      tokensPerSec: 61,
      promptTokens: 24,
      completionTokens: 12,
      at: new Date().toISOString()
    };
    const outboundSend = vi.fn(async () => ({ status: "sent" as const, messageId: "outbound-hot" }));

    const result = await handleLinqWebhook(rawBody, signedHeaders(rawBody, "evt-hot-1"), {
      secret,
      db,
      processInline: true,
      track: vi.fn(),
      outboundSend,
      reply: vi.fn(async () => ({ text: "The poll closes at the deadline. Text STOP to leave.", telemetry }))
    });

    expect(result.status).toBe(200);
    expect(result.body.ai).toEqual({
      provider: "nebius",
      model: "mock-nebius-model",
      latencyMs: 380,
      tokensPerSec: 61
    });
    expect(outboundSend).toHaveBeenCalledTimes(1);
    expect(player.id).toBeTruthy();
  });





  it("records a valid referral code from JOIN on the new game", async () => {
    const db = new MockMemoryDatabaseClient();
    const referrer = await games.create(
      { code: "OLD", name: "MOCK referrer", state: "REVEALED", ref_code: "0123456789abcdef0123456789abcdef" },
      db
    );
    const referred = await games.create({ code: "NEW", name: "MOCK referred", state: "OPEN" }, db);
    const payload = inboundJoinPayload("evt-ref-join-1");
    payload.data.parts = [{ type: "text", value: "JOIN NEW 0123456789abcdef0123456789abcdef" }];
    const rawBody = JSON.stringify(payload);

    const result = await handleLinqWebhook(rawBody, signedHeaders(rawBody, "evt-ref-join-1"), {
      secret,
      db,
      processInline: true,
      track: vi.fn(),
      conductor: vi.fn(async () => undefined),
      outboundSend: vi.fn(async () => ({ status: "sent" as const }))
    });

    expect(result.status).toBe(200);
    expect(db.rows("games").find((row) => row.id === referred.id)?.referred_by_game_id).toBe(referrer.id);
  });

  it("forwards an interviewer wish update to the Conductor after the player DM", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "TEST", name: "MOCK webhook game", state: "INTERVIEWING" }, db);
    const player = await players.create(
      {
        game_id: game.id,
        handle: "+15550000001",
        display_name: "Mock Player",
        dm_chat_id: "dm-chat-1",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    const payload = inboundJoinPayload("evt-dm-wish-1");
    payload.data.parts = [{ type: "text", value: "I like books" }];
    const rawBody = JSON.stringify(payload);
    const conductorEvents: InternalEvent[] = [];
    const now = new Date().toISOString();

    const result = await handleLinqWebhook(rawBody, signedHeaders(rawBody, "evt-dm-wish-1"), {
      secret,
      db,
      processInline: true,
      track: vi.fn(),
      interviewer: vi.fn(async () => ({
        profile: {
          id: "11111111-1111-4111-8111-111111111111",
          game_id: game.id,
          player_id: player.id,
          likes: ["books"],
          dislikes: [],
          sizes_json: {},
          notes: null,
          source: "text" as const,
          raw_ref: null,
          vision_summary: null,
          created_at: now,
          updated_at: now
        },
        intents: []
      })),
      conductor: async (event: InternalEvent) => {
        conductorEvents.push(event);
      },
      outboundSend: vi.fn(async () => ({ status: "sent" as const }))
    });

    expect(result.status).toBe(200);
    expect(conductorEvents.map((event) => event.type)).toEqual(["player.dm", "wish.updated"]);
  });

  it("reads a poll vote once even when the vote webhook is delivered twice", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "TEST", name: "MOCK webhook game", state: "POLLING", group_chat_id: "group-chat-1" },
      db
    );
    await players.create(
      {
        game_id: game.id,
        handle: "+15550000001",
        display_name: "Mock Player",
        dm_chat_id: "dm-chat-1",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    const poll = await polls.create(
      {
        game_id: game.id,
        purpose: "budget",
        linq_message_id: "poll-message-1",
        options_json: [
          { option_id: "opt-10", text: "$10", votes: 0 },
          { option_id: "opt-20", text: "$20", votes: 0 }
        ],
        closes_at: new Date(Date.now() + 60000).toISOString()
      },
      db
    );
    const payload = {
      event_type: "poll.vote.added",
      event_id: "evt-vote-1",
      data: {
        message_id: "poll-message-1",
        option_id: "opt-20",
        sender_handle: { handle: "+15550000001" },
        chat: { id: "group-chat-1", is_group: true }
      }
    };
    const rawBody = JSON.stringify(payload);
    const conductorEvents: InternalEvent[] = [];
    const deps = {
      secret,
      db,
      processInline: true,
      track: vi.fn(),
      conductor: async (event: InternalEvent) => {
        conductorEvents.push(event);
      },
      outboundSend: vi.fn(async () => ({ status: "sent" as const }))
    };

    const first = await handleLinqWebhook(rawBody, signedHeaders(rawBody, "evt-vote-1"), deps);
    const second = await handleLinqWebhook(rawBody, signedHeaders(rawBody, "evt-vote-1"), deps);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(db.rows("polls").find((row) => row.id === poll.id)?.options_json).toEqual([
      { option_id: "opt-10", text: "$10", votes: 0 },
      { option_id: "opt-20", text: "$20", votes: 1 }
    ]);
    expect(conductorEvents).toHaveLength(1);
    expect(conductorEvents[0]).toMatchObject({ type: "poll.vote", option_id: "opt-20", op: "add" });
  });

  it("supports STOP by marking the player LEFT once and sending one farewell", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "TEST", name: "MOCK webhook game", state: "OPEN" }, db);
    const player = await players.create(
      {
        game_id: game.id,
        handle: "+15550000001",
        display_name: "Mock Player",
        dm_chat_id: "dm-chat-1",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    const payload = inboundJoinPayload("evt-stop-1");
    payload.data.parts = [{ type: "text", value: "STOP" }];
    const rawBody = JSON.stringify(payload);
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "stop-out" };
    });
    const systemTextSend = vi.fn(async (input: { chatId: string; text: string; idempotencyKey: string }) => {
      void input;
      return { messageId: "system-stop" };
    });

    const result = await handleLinqWebhook(rawBody, signedHeaders(rawBody, "evt-stop-1"), {
      secret,
      db,
      processInline: true,
      track: vi.fn(),
      outboundSend,
      systemTextSend,
      conductor: vi.fn(async () => undefined)
    });

    expect(result.status).toBe(200);
    expect(db.rows("players").find((row) => row.id === player.id)?.state).toBe("LEFT");
    // The trust layer handles STOP globally: one carrier-style confirmation via
    // the system text path, nothing through the game outbox.
    expect(systemTextSend).toHaveBeenCalledTimes(1);
    expect(String(systemTextSend.mock.calls[0][0].text)).toMatch(/opted out/i);
    expect(outboundSend).not.toHaveBeenCalled();
  });


  it("supports STOP in the group and sends the farewell in the existing DM", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "TEST", name: "MOCK webhook game", state: "OPEN", group_chat_id: "group-chat-1" },
      db
    );
    const player = await players.create(
      {
        game_id: game.id,
        handle: "+15550000001",
        display_name: "Mock Player",
        dm_chat_id: "dm-chat-1",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    const payload = inboundJoinPayload("evt-group-stop-1");
    payload.data.chat = { id: "group-chat-1", is_group: true };
    payload.data.parts = [{ type: "text", value: "LEAVE" }];
    const rawBody = JSON.stringify(payload);
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "group-stop-out" };
    });
    const conductor = vi.fn(async () => undefined);

    const result = await handleLinqWebhook(rawBody, signedHeaders(rawBody, "evt-group-stop-1"), {
      secret,
      db,
      processInline: true,
      track: vi.fn(),
      outboundSend,
      conductor
    });

    expect(result.status).toBe(200);
    expect(db.rows("players").find((row) => row.id === player.id)?.state).toBe("LEFT");
    expect(outboundSend).toHaveBeenCalledTimes(1);
    expect(outboundSend.mock.calls[0][0].chatId).toBe("dm-chat-1");
    expect(conductor).not.toHaveBeenCalled();
  });

  it("answers HELP with the help text and touches nothing else", async () => {
    const db = new MockMemoryDatabaseClient();
    const payload = inboundJoinPayload("evt-help-1");
    payload.data.parts = [{ type: "text", value: "HELP" }];
    const rawBody = JSON.stringify(payload);
    const systemTextSend = vi.fn(async (input: { chatId: string; text: string; idempotencyKey: string }) => {
      void input;
      return { messageId: "system-help" };
    });
    const conductor = vi.fn(async () => undefined);

    const result = await handleLinqWebhook(rawBody, signedHeaders(rawBody, "evt-help-1"), {
      secret,
      db,
      processInline: true,
      track: vi.fn(),
      systemTextSend,
      outboundSend: vi.fn(async () => ({ status: "sent" as const })),
      conductor
    });

    expect(result.status).toBe(200);
    expect(systemTextSend).toHaveBeenCalledTimes(1);
    expect(systemTextSend.mock.calls[0][0].text).toMatch(/STOP to opt out/);
    expect(conductor).not.toHaveBeenCalled();
    expect(db.rows("players")).toHaveLength(0);
  });

  it("DELETE ME erases a player who has left and suppresses the number", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "TEST", name: "MOCK webhook game", state: "OPEN" }, db);
    const player = await players.create(
      {
        game_id: game.id,
        handle: "+15550000001",
        display_name: "Mock Player",
        dm_chat_id: "dm-chat-1",
        // Spec 2.2: DELETE ME only proceeds once the player has LEFT.
        state: "LEFT",
        joined_via: "manual"
      },
      db
    );
    const payload = inboundJoinPayload("evt-delete-me-1");
    payload.data.parts = [{ type: "text", value: "DELETE ME" }];
    const rawBody = JSON.stringify(payload);
    const systemTextSend = vi.fn(async (input: { chatId: string; text: string; idempotencyKey: string }) => {
      void input;
      return { messageId: "system-delete" };
    });

    const result = await handleLinqWebhook(rawBody, signedHeaders(rawBody, "evt-delete-me-1"), {
      secret,
      db,
      processInline: true,
      track: vi.fn(),
      systemTextSend,
      outboundSend: vi.fn(async () => ({ status: "sent" as const })),
      conductor: vi.fn(async () => undefined)
    });

    expect(result.status).toBe(200);
    expect(systemTextSend).toHaveBeenCalledTimes(1);
    expect(systemTextSend.mock.calls[0][0].text).toMatch(/erased/i);
    const erased = db.rows("players").find((row) => row.id === player.id);
    expect(String(erased?.handle)).toMatch(/^deleted:/);
    expect(erased?.display_name).toBe("Deleted user");
    expect(erased?.dm_chat_id).toBeNull();
    expect(db.rows("opt_outs")).toHaveLength(1);
    expect(JSON.stringify(db.rows("opt_outs"))).not.toContain("5550000001");
    expect(db.rows("deletion_requests")).toHaveLength(1);
  });

  it("after STOP, outbound DM sends to the suppressed player are blocked", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "TEST", name: "MOCK webhook game", state: "OPEN" }, db);
    const player = await players.create(
      {
        game_id: game.id,
        handle: "+15550000001",
        display_name: "Mock Player",
        dm_chat_id: "dm-chat-1",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    const { addSuppression } = await import("../trust");
    await addSuppression("+15550000001", "keyword_stop", db);
    const { send } = await import("./outbound");

    const result = await send(
      {
        gameId: game.id,
        chatId: "dm-chat-1",
        parts: [{ type: "text", value: "hello again" }],
        idempotencyKey: "test-suppression-block",
        agent: "conductor"
      },
      { db }
    );

    expect(result.status).toBe("blocked");
    expect(db.rows("outbox")).toHaveLength(0);
    void player;
  });

  it("a suppressed number gets total silence until START, even for JOIN", async () => {
    const db = new MockMemoryDatabaseClient();
    await games.create({ code: "TEST", name: "MOCK webhook game", state: "OPEN" }, db);
    const { addSuppression, removeSuppression } = await import("../trust");
    await addSuppression("+15550000001", "keyword_stop", db);
    const payload = inboundJoinPayload("evt-suppressed-join");
    const rawBody = JSON.stringify(payload);
    const outboundSend = vi.fn(async () => ({ status: "sent" as const }));
    const systemTextSend = vi.fn(async () => ({ messageId: "sys" }));
    const conductor = vi.fn(async () => undefined);

    const result = await handleLinqWebhook(rawBody, signedHeaders(rawBody, "evt-suppressed-join"), {
      secret,
      db,
      processInline: true,
      track: vi.fn(),
      outboundSend,
      systemTextSend,
      conductor
    });

    expect(result.status).toBe(200);
    expect(outboundSend).not.toHaveBeenCalled();
    expect(systemTextSend).not.toHaveBeenCalled();
    expect(conductor).not.toHaveBeenCalled();
    expect(db.rows("players")).toHaveLength(0);
    void removeSuppression;
  });

  it("flushOutbox drops a queued DM when the recipient opted out after queueing", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "TEST", name: "MOCK webhook game", state: "OPEN" }, db);
    await players.create(
      {
        game_id: game.id,
        handle: "+15550000001",
        display_name: "Mock Player",
        dm_chat_id: "dm-chat-1",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    const { addSuppression } = await import("../trust");
    const { outbox } = await import("../db");
    await outbox.enqueue(
      {
        game_id: game.id,
        chat_id: "dm-chat-1",
        payload_json: { parts: [{ type: "text", value: "queued before opt-out" }], agent: "conductor" },
        idempotency_key: "test-flush-suppression",
        not_before: new Date(Date.now() - 1000).toISOString()
      },
      db
    );
    await addSuppression("+15550000001", "keyword_stop", db);
    const { flushOutbox } = await import("./outbound");
    const linqSend = vi.fn(async () => ({ messageId: "should-never-send" }));

    const result = await flushOutbox({ db, linq: { sendMessage: linqSend }, limit: 5 });

    expect(linqSend).not.toHaveBeenCalled();
    expect(result.sent).toBe(0);
    expect(db.rows("outbox")[0]?.status).toBe("dead");
  });

});
