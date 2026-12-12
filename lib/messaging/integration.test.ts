import { describe, expect, it, vi } from "vitest";
import { games, players } from "../db";
import { MockMemoryDatabaseClient } from "../linq/testing/memory-db";
import { send } from "../linq/outbound";
import { processNormalizedInboundEvent } from "../linq/processor";
import { createFakeMessagingProvider } from "./fake";

const allowGuardian = () => ({ verdict: "allow" as const, ruleId: "none", reason: "test allow" });

describe("[MOCK] outbound provider integration", () => {
  it("sends direct messages through the provider interface with recipient handles", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "PROV", name: "MOCK provider", state: "OPEN" }, db);
    await players.create(
      {
        game_id: game.id,
        handle: "+15550000001",
        display_name: "Mock Player",
        dm_chat_id: "dm-chat",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    const sendDirect = vi.fn(async () => ({ messageId: "provider-message-1" }));
    const sendGroup = vi.fn(async () => ({ messageId: "unused" }));

    const result = await send(
      {
        gameId: game.id,
        chatId: "dm-chat",
        parts: [{ type: "text", value: "hello" }],
        idempotencyKey: "provider-key",
        agent: "conductor"
      },
      { db, guardian: allowGuardian, messaging: { sendDirect, sendGroup }, now: () => new Date("2026-12-12T12:00:00Z") }
    );

    expect(result).toEqual({ status: "sent", messageId: "provider-message-1" });
    expect(sendDirect).toHaveBeenCalledWith(expect.objectContaining({
      gameId: game.id,
      chatId: "dm-chat",
      to: "+15550000001",
      idempotencyKey: "provider-key"
    }));
    expect(sendGroup).not.toHaveBeenCalled();
  });
});


describe("[MOCK] fan-out group relay integration", () => {

  it("fans out an outbound relay through the fake provider without double-prefixing or echoing the sender", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "ABCD", name: "MOCK fanout", state: "OPEN", group_chat_id: "fake-fanout:game-1" },
      db
    );
    const sender = await players.create(
      {
        game_id: game.id,
        handle: "+15550000001",
        display_name: "Sam",
        dm_chat_id: "dm-sam",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    await players.create(
      {
        game_id: game.id,
        handle: "+15550000002",
        display_name: "Alex",
        dm_chat_id: "dm-alex",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    const provider = createFakeMessagingProvider({ env: { FAKE_NATIVE_GROUPS: "false" } });

    const result = await send(
      {
        gameId: game.id,
        chatId: "fake-fanout:game-1",
        parts: [{ type: "text", value: "[Santa · ABCD] Sam: hello" }],
        idempotencyKey: "fanout-integration-key",
        agent: "system",
        senderPlayerId: sender.id
      },
      { db, guardian: allowGuardian, messaging: provider, now: () => new Date("2026-12-12T12:00:00Z") }
    );

    expect(result.status).toBe("sent");
    expect(provider.sent).toHaveLength(1);
    expect(provider.sent[0]).toMatchObject({
      to: "+15550000002",
      text: "[Santa · ABCD] Sam: hello",
      fanout: true
    });
  });


  it("does not relay messages from players who already left", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "ABCD", name: "MOCK fanout", state: "OPEN", group_chat_id: "fake-fanout:game-1" },
      db
    );
    const player = await players.create(
      {
        game_id: game.id,
        handle: "+15550000001",
        display_name: "Sam",
        dm_chat_id: "dm-chat",
        state: "LEFT",
        joined_via: "manual"
      },
      db
    );
    const outboundSend = vi.fn(async () => ({ status: "sent" as const, messageId: "relay-1" }));
    const conductor = vi.fn(async () => undefined);

    await processNormalizedInboundEvent(
      {
        kind: "message",
        eventType: "message.received",
        eventId: "event-left",
        messageId: "message-left",
        chatId: "fake-fanout:game-1",
        isGroup: true,
        senderHandle: player.handle,
        text: "I should not be relayed",
        media: []
      },
      {
        db,
        outboundSend,
        conductor,
        messagingProvider: { capabilities: { nativeGroups: false, nativePolls: false, fanoutGroups: true } }
      }
    );

    expect(outboundSend).not.toHaveBeenCalled();
    expect(conductor).not.toHaveBeenCalled();
  });


  it("drops ambiguous fan-out replies when colliding games both include the sender", async () => {
    const db = new MockMemoryDatabaseClient();
    for (const code of ["ABCD", "WXYZ"]) {
      const game = await games.create(
        { code, name: `MOCK fanout ${code}`, state: "OPEN", group_chat_id: "twilio-fanout:+15550001000" },
        db
      );
      await players.create(
        {
          game_id: game.id,
          handle: "+15550000001",
          display_name: "Sam",
          dm_chat_id: `dm-${code}`,
          state: "CONSENTED",
          joined_via: "manual"
        },
        db
      );
    }
    const outboundSend = vi.fn(async () => ({ status: "sent" as const, messageId: "relay-1" }));
    const conductor = vi.fn(async () => undefined);

    await processNormalizedInboundEvent(
      {
        kind: "message",
        eventType: "message.received",
        eventId: "event-ambiguous",
        messageId: "message-ambiguous",
        chatId: "twilio-fanout:+15550001000",
        isGroup: true,
        senderHandle: "+15550000001",
        text: "ambiguous reply",
        media: []
      },
      {
        db,
        outboundSend,
        conductor,
        messagingProvider: { capabilities: { nativeGroups: false, nativePolls: false, fanoutGroups: true } }
      }
    );

    expect(outboundSend).not.toHaveBeenCalled();
    expect(conductor).not.toHaveBeenCalled();
  });

  it("relays a normalized group message with the Santa prefix and sender metadata", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "ABCD", name: "MOCK fanout", state: "OPEN", group_chat_id: "fake-fanout:game-1" },
      db
    );
    const player = await players.create(
      {
        game_id: game.id,
        handle: "+15550000001",
        display_name: "Sam",
        dm_chat_id: "dm-chat",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    const outboundSend = vi.fn(async () => ({ status: "sent" as const, messageId: "relay-1" }));
    const conductor = vi.fn(async () => undefined);

    await processNormalizedInboundEvent(
      {
        kind: "message",
        eventType: "message.received",
        eventId: "event-1",
        messageId: "message-1",
        chatId: "fake-fanout:game-1",
        isGroup: true,
        senderHandle: player.handle,
        text: "I can do the wrapping",
        media: [{ url: "https://media.example.test/inbound.jpg", mime: "image/jpeg", kind: "image" }]
      },
      {
        db,
        outboundSend,
        conductor,
        messagingProvider: { capabilities: { nativeGroups: false, nativePolls: false, fanoutGroups: true } }
      }
    );

    expect(outboundSend).toHaveBeenCalledWith(
      expect.objectContaining({
        gameId: game.id,
        chatId: "fake-fanout:game-1",
        senderPlayerId: player.id,
        parts: [
          { type: "text", value: "[Santa · ABCD] Sam: I can do the wrapping" },
          { type: "media", url: "https://media.example.test/inbound.jpg", mime: "image/jpeg" }
        ]
      }),
      { db }
    );
    expect(conductor).toHaveBeenCalledWith(expect.objectContaining({ type: "group.message", sender_player_id: player.id }));
  });
});
