import { describe, expect, it, vi } from "vitest";
import { copy } from "../agents/conductor/copy";
import { games, players } from "../db";
import type { InternalEvent, OutboundIntent } from "../types";
import { send, type SystemTextMessage } from "./outbound";
import type { LinqMessageContent } from "./client";
import { processWebhookPayload, type ProcessWebhookDependencies } from "./processor";
import { signLinqWebhookBodyForTest } from "./signature";
import { MockMemoryDatabaseClient } from "./testing/memory-db";
import { handleLinqWebhook } from "./webhook";

const keyBytes = Buffer.from("santa-protocol-zero-signup-test-key");
const secret = `whsec_${keyBytes.toString("base64")}`;

interface InboundInput {
  eventId: string;
  messageId: string;
  chatId?: string;
  handle?: string;
  text: string;
}

function inboundPayload(input: InboundInput) {
  return {
    api_version: "v3",
    webhook_version: "2026-02-03",
    event_type: "message.received",
    event_id: input.eventId,
    created_at: new Date().toISOString(),
    data: {
      id: input.messageId,
      chat: { id: input.chatId ?? "dm-zero-1", is_group: false },
      sender_handle: { handle: input.handle ?? "+15550000001" },
      parts: [{ type: "text", value: input.text }]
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

function mockProcessorDeps(db: MockMemoryDatabaseClient) {
  const outboundSend = vi.fn(async (intent: OutboundIntent) => {
    void intent;
    return { status: "sent" as const, messageId: "outbound-zero" };
  });
  const systemTextSend = vi.fn(async (input: SystemTextMessage) => {
    void input;
    return { messageId: "system-zero" };
  });
  const conductorEvents: InternalEvent[] = [];
  const deps: ProcessWebhookDependencies = {
    db,
    appUrl: null,
    outboundSend,
    systemTextSend,
    track: vi.fn(),
    conductor: async (event: InternalEvent) => {
      conductorEvents.push(event);
    }
  };
  return { deps, outboundSend, systemTextSend, conductorEvents };
}

async function onlyZeroSignupGame(db: MockMemoryDatabaseClient) {
  const openGames = await games.listByState("OPEN", db);
  expect(openGames).toHaveLength(1);
  return openGames[0];
}

describe("[MOCK] zero-signup inbound JOIN", () => {
  it("creates a live OPEN game and host for a bare JOIN, then welcomes without a URL", async () => {
    const db = new MockMemoryDatabaseClient();
    const { deps, outboundSend, conductorEvents } = mockProcessorDeps(db);

    await processWebhookPayload(
      inboundPayload({ eventId: "evt-zero-join", messageId: "msg-zero-join", text: "  jOiN\t" }),
      deps
    );

    const game = await onlyZeroSignupGame(db);
    expect(game).toMatchObject({ state: "OPEN", is_demo: false, currency: "usd", budget_minor: 0 });
    const roster = await players.listByGame(game.id, db);
    expect(roster).toHaveLength(1);
    expect(roster[0]).toMatchObject({
      handle: "+15550000001",
      dm_chat_id: "dm-zero-1",
      state: "CONSENTED"
    });
    expect(game.organiser_player_id).toBe(roster[0].id);

    expect(outboundSend).toHaveBeenCalledTimes(2);
    const welcomeIntent = outboundSend.mock.calls[0][0];
    const welcome = String(welcomeIntent.parts[0].value);
    expect(welcomeIntent.gameId).toBe(game.id);
    expect(welcomeIntent.chatId).toBe("dm-zero-1");
    expect(welcome).toContain(game.code);
    expect(welcome).toContain(`JOIN ${game.code}`);
    expect(welcome).toContain("this number");
    expect(welcome).not.toMatch(/(?:https?:\/\/|www\.)/i);
    expect(String(outboundSend.mock.calls[1][0].parts[0].value)).toBe(copy.zeroSignupNextSteps);
    expect(conductorEvents).toEqual([{ type: "player.joined", game_id: game.id, player_id: roster[0].id }]);
  });

  it("answers any other first DM text with the join explainer and creates no game", async () => {
    const db = new MockMemoryDatabaseClient();
    const { deps, outboundSend, systemTextSend, conductorEvents } = mockProcessorDeps(db);

    await processWebhookPayload(
      inboundPayload({ eventId: "evt-zero-random", messageId: "msg-zero-random", text: "hello, is this Santa?" }),
      deps
    );

    // Zero-signup requires an explicit JOIN. A casual or unknown first text must
    // not silently create a game; it gets the friendly join explainer instead.
    expect(await db.count("games")).toBe(0);
    expect(systemTextSend).toHaveBeenCalledTimes(1);
    expect(systemTextSend.mock.calls[0][0].text).toBe(copy.helpUnknown);
    expect(outboundSend).not.toHaveBeenCalled();
    expect(conductorEvents).toHaveLength(0);
  });

  it("keeps valid JOIN <CODE> behaviour and joins the existing game", async () => {
    const db = new MockMemoryDatabaseClient();
    const existing = await games.create({ code: "VALID", name: "MOCK existing", state: "OPEN" }, db);
    const { deps, outboundSend, systemTextSend, conductorEvents } = mockProcessorDeps(db);

    await processWebhookPayload(
      inboundPayload({ eventId: "evt-valid-join", messageId: "msg-valid-join", text: "join valid" }),
      deps
    );

    expect(await db.count("games")).toBe(1);
    const roster = await players.listByGame(existing.id, db);
    expect(roster).toHaveLength(1);
    expect(roster[0].game_id).toBe(existing.id);
    expect(outboundSend).toHaveBeenCalledTimes(2);
    expect(String(outboundSend.mock.calls[0][0].parts[0].value)).toBe(copy.zeroSignupWelcome(existing.code));
    expect(String(outboundSend.mock.calls[1][0].parts[0].value)).toBe(copy.zeroSignupNextSteps);
    expect(systemTextSend).not.toHaveBeenCalled();
    expect(conductorEvents).toEqual([{ type: "player.joined", game_id: existing.id, player_id: roster[0].id }]);
  });

  it("sends guest rather than host guidance when the game already has an organiser", async () => {
    const db = new MockMemoryDatabaseClient();
    const hostless = await games.create({ code: "GUEST", name: "MOCK guest join", state: "OPEN" }, db);
    const organiser = await players.create(
      {
        game_id: hostless.id,
        handle: "+15550000009",
        display_name: "Mock Host",
        dm_chat_id: "dm-host",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    const existing = (await games.update(hostless.id, { organiser_player_id: organiser.id }, db)) ?? hostless;
    const { deps, outboundSend } = mockProcessorDeps(db);

    await processWebhookPayload(
      inboundPayload({ eventId: "evt-guest-join", messageId: "msg-guest-join", text: "JOIN GUEST" }),
      deps
    );

    expect(outboundSend).toHaveBeenCalledTimes(2);
    expect(String(outboundSend.mock.calls[0][0].parts[0].value)).toBe(copy.welcome(existing.code));
    expect(String(outboundSend.mock.calls[1][0].parts[0].value)).toBe(copy.joinNextSteps);
  });

  it("answers a repeated coded JOIN with already-in guidance instead of silence", async () => {
    const db = new MockMemoryDatabaseClient();
    const existing = await games.create({ code: "AGAIN", name: "MOCK repeated join", state: "OPEN" }, db);
    const { deps, outboundSend, conductorEvents } = mockProcessorDeps(db);
    const payload = inboundPayload({ eventId: "evt-repeat-coded", messageId: "msg-repeat-coded", text: "JOIN AGAIN" });

    await processWebhookPayload(payload, deps);
    await processWebhookPayload(
      inboundPayload({ eventId: "evt-repeat-coded-2", messageId: "msg-repeat-coded-2", text: "JOIN AGAIN" }),
      deps
    );

    expect(await players.listByGame(existing.id, db)).toHaveLength(1);
    expect(outboundSend).toHaveBeenCalledTimes(3);
    expect(String(outboundSend.mock.calls[2][0].parts[0].value)).toBe(copy.alreadyJoined(existing.code));
    expect(conductorEvents.filter((event) => event.type === "player.joined")).toHaveLength(1);
  });

  it.each(["LOCKED", "INTERVIEWING", "REVEALED"] as const)(
    "refuses a new coded JOIN after joining closes in %s with a clear reply",
    async (state) => {
      const db = new MockMemoryDatabaseClient();
      const existing = await games.create({ code: `CLO${state.length}`, name: "MOCK closed join", state }, db);
      const { deps, outboundSend, systemTextSend, conductorEvents } = mockProcessorDeps(db);

      await processWebhookPayload(
        inboundPayload({ eventId: `evt-closed-${state}`, messageId: `msg-closed-${state}`, text: `JOIN ${existing.code}` }),
        deps
      );

      expect(await players.listByGame(existing.id, db)).toHaveLength(0);
      expect(outboundSend).not.toHaveBeenCalled();
      expect(systemTextSend).toHaveBeenCalledTimes(1);
      expect(String(systemTextSend.mock.calls[0][0].text)).toContain("joining is closed");
      expect(conductorEvents).toEqual([]);
    }
  );

  it("answers an unknown JOIN code without creating a game or going silent", async () => {
    const db = new MockMemoryDatabaseClient();
    const { deps, outboundSend, systemTextSend, conductorEvents } = mockProcessorDeps(db);

    await processWebhookPayload(
      inboundPayload({ eventId: "evt-unknown-join", messageId: "msg-unknown-join", text: "JOIN NOPE" }),
      deps
    );

    expect(await db.count("games")).toBe(0);
    expect(await db.count("players")).toBe(0);
    expect(outboundSend).not.toHaveBeenCalled();
    expect(systemTextSend).toHaveBeenCalledTimes(1);
    expect(systemTextSend.mock.calls[0][0]).toEqual({
      chatId: "dm-zero-1",
      text: copy.joinUnknown,
      idempotencyKey: "linq:inbound:msg-unknown-join:system:unknown-join"
    });
    expect(conductorEvents).toEqual([]);
  });

  it("can send the unknown-code reply through an injected Linq sender", async () => {
    const db = new MockMemoryDatabaseClient();
    const { deps } = mockProcessorDeps(db);
    delete deps.systemTextSend;
    const sendMessage = vi.fn(async (chatId: string, message: LinqMessageContent) => {
      void chatId;
      void message;
      return { messageId: "linq-unknown" };
    });
    deps.linq = { sendMessage };

    await processWebhookPayload(
      inboundPayload({ eventId: "evt-unknown-linq", messageId: "msg-unknown-linq", text: "JOIN NOPE" }),
      deps
    );

    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0][0]).toBe("dm-zero-1");
    expect(sendMessage.mock.calls[0][1]).toMatchObject({
      parts: [{ type: "text", value: copy.joinUnknown }],
      idempotency_key: "linq:inbound:msg-unknown-linq:system:unknown-join"
    });
  });

  it("uses the guarded game outbound path for an unknown code from a known active player", async () => {
    const db = new MockMemoryDatabaseClient();
    const existing = await games.create({ code: "KNOWN", name: "MOCK known", state: "OPEN" }, db);
    const player = await players.create(
      {
        game_id: existing.id,
        handle: "+15550000001",
        display_name: "Mock Player",
        dm_chat_id: "dm-zero-1",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    const { deps, outboundSend, systemTextSend } = mockProcessorDeps(db);

    await processWebhookPayload(
      inboundPayload({ eventId: "evt-known-unknown", messageId: "msg-known-unknown", text: "JOIN NOPE" }),
      deps
    );

    expect(await db.count("games")).toBe(1);
    expect(systemTextSend).not.toHaveBeenCalled();
    expect(outboundSend).toHaveBeenCalledTimes(1);
    expect(outboundSend.mock.calls[0][0]).toMatchObject({
      gameId: existing.id,
      chatId: "dm-zero-1",
      idempotencyKey: `game:${existing.id}:conductor:unknown-join:${player.id}:msg-known-unknown`
    });
    expect(String(outboundSend.mock.calls[0][0].parts[0].value)).toBe(copy.joinUnknown);
  });

  it("does not join a coded JOIN sent inside a group chat", async () => {
    const db = new MockMemoryDatabaseClient();
    const existing = await games.create({ code: "GROUPCODE", name: "MOCK group join", state: "OPEN" }, db);
    const { deps, outboundSend, systemTextSend, conductorEvents } = mockProcessorDeps(db);
    const payload = inboundPayload({ eventId: "evt-group-code-join", messageId: "msg-group-code-join", text: "JOIN GROUPCODE" });
    payload.data.chat = { id: "some-group-chat", is_group: true };

    await processWebhookPayload(payload, deps);

    expect(await players.listByGame(existing.id, db)).toHaveLength(0);
    expect(outboundSend).not.toHaveBeenCalled();
    expect(systemTextSend).not.toHaveBeenCalled();
    expect(conductorEvents).toEqual([]);
  });

  it("reminds a known active player of the existing code instead of creating a duplicate game", async () => {
    const db = new MockMemoryDatabaseClient();
    const { deps, outboundSend, conductorEvents } = mockProcessorDeps(db);

    await processWebhookPayload(
      inboundPayload({ eventId: "evt-first-join", messageId: "msg-first-join", text: "JOIN" }),
      deps
    );
    const game = await onlyZeroSignupGame(db);
    await processWebhookPayload(
      inboundPayload({ eventId: "evt-repeat-join", messageId: "msg-repeat-join", text: "  join  " }),
      deps
    );

    expect(await db.count("games")).toBe(1);
    expect(await db.count("players")).toBe(1);
    expect(outboundSend).toHaveBeenCalledTimes(3);
    const reminder = String(outboundSend.mock.calls[2][0].parts[0].value);
    expect(reminder).toBe(copy.joinReminder(game.code));
    expect(reminder).toContain(game.code);
    expect(reminder).toContain(`JOIN ${game.code}`);
    expect(conductorEvents).toHaveLength(1);
  });

  it("still honours STOP after a zero-signup join", async () => {
    const db = new MockMemoryDatabaseClient();
    const { deps, outboundSend } = mockProcessorDeps(db);

    await processWebhookPayload(
      inboundPayload({ eventId: "evt-zero-before-stop", messageId: "msg-zero-before-stop", text: "JOIN" }),
      deps
    );
    const game = await onlyZeroSignupGame(db);
    await processWebhookPayload(
      inboundPayload({ eventId: "evt-zero-stop", messageId: "msg-zero-stop", text: "STOP" }),
      deps
    );

    const roster = await players.listByGame(game.id, db);
    expect(roster[0].state).toBe("LEFT");
    expect(outboundSend).toHaveBeenCalledTimes(3);
    expect(String(outboundSend.mock.calls[2][0].parts[0].value)).toBe(copy.stopped);
  });

  it("sends a configured live-board link only as the follow-up after the no-link welcome", async () => {
    const db = new MockMemoryDatabaseClient();
    const { deps, outboundSend } = mockProcessorDeps(db);
    deps.appUrl = "https://santa.example";

    await processWebhookPayload(
      inboundPayload({ eventId: "evt-live-link", messageId: "msg-live-link", text: "JOIN" }),
      deps
    );

    const game = await onlyZeroSignupGame(db);
    expect(outboundSend).toHaveBeenCalledTimes(4);
    const first = String(outboundSend.mock.calls[0][0].parts[0].value);
    const second = String(outboundSend.mock.calls[1][0].parts[0].value);
    const third = String(outboundSend.mock.calls[2][0].parts[0].value);
    const fourth = String(outboundSend.mock.calls[3][0].parts[0].value);
    expect(first).not.toMatch(/(?:https?:\/\/|www\.)/i);
    expect(second).toBe(copy.zeroSignupNextSteps);
    expect(second).not.toMatch(/(?:https?:\/\/|www\.)/i);
    expect(third).toBe(copy.inviteLink(`https://santa.example/j/${game.code}`));
    expect(fourth).toBe(copy.liveBoard(`https://santa.example/live/${game.code}`));
  });

  it("passes the real Guardian and outbound queue for the welcome and live-board follow-up", async () => {
    const db = new MockMemoryDatabaseClient();
    const { deps } = mockProcessorDeps(db);
    deps.appUrl = "https://santa.example";
    let outboundCount = 0;
    const sendMessage = vi.fn(async (chatId: string, message: LinqMessageContent) => {
      void chatId;
      void message;
      outboundCount += 1;
      return { messageId: `linq-zero-${outboundCount}` };
    });
    deps.outboundSend = (intent) => send(intent, { db, linq: { sendMessage }, flush: true });

    await processWebhookPayload(
      inboundPayload({ eventId: "evt-real-outbound", messageId: "msg-real-outbound", text: "JOIN" }),
      deps
    );

    const game = await onlyZeroSignupGame(db);
    expect(sendMessage).toHaveBeenCalledTimes(4);
    const first = sendMessage.mock.calls[0][1];
    const second = sendMessage.mock.calls[1][1];
    const third = sendMessage.mock.calls[2][1];
    const fourth = sendMessage.mock.calls[3][1];
    expect(String(first.parts?.[0]?.value)).toContain(`JOIN ${game.code}`);
    expect(String(first.parts?.[0]?.value)).not.toMatch(/(?:https?:\/\/|www\.)/i);
    expect(String(second.parts?.[0]?.value)).toBe(copy.zeroSignupNextSteps);
    expect(String(third.parts?.[0]?.value)).toContain(`https://santa.example/j/${game.code}`);
    expect(String(fourth.parts?.[0]?.value)).toContain(`https://santa.example/live/${game.code}`);
    expect(db.rows("guardian_events").map((row) => row.verdict)).toEqual(["allowed", "allowed", "allowed", "allowed"]);
    expect(db.rows("outbox").map((row) => row.status)).toEqual(["sent", "sent", "sent", "sent"]);
  });

  it("is idempotent when the same inbound webhook is retried", async () => {
    const db = new MockMemoryDatabaseClient();
    const { deps, outboundSend, conductorEvents } = mockProcessorDeps(db);
    const payload = inboundPayload({ eventId: "evt-zero-retry", messageId: "msg-zero-retry", text: "JOIN" });
    const rawBody = JSON.stringify(payload);
    const webhookDeps = { ...deps, secret, processInline: true };

    const first = await handleLinqWebhook(rawBody, signedHeaders(rawBody, "evt-zero-retry"), webhookDeps);
    const second = await handleLinqWebhook(rawBody, signedHeaders(rawBody, "evt-zero-retry"), webhookDeps);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ duplicate: true });
    expect(await db.count("games")).toBe(1);
    expect(await db.count("players")).toBe(1);
    expect(outboundSend).toHaveBeenCalledTimes(2);
    expect(conductorEvents).toHaveLength(1);
    expect(await db.count("webhook_events")).toBe(1);
  });
});
