import { describe, expect, it, vi } from "vitest";
import type { Messenger } from "../messaging/messenger";
import { createFakeAdapter } from "../messaging";
import { createMessengerMessagingPort } from "./messaging-adapter";

function messengerDouble() {
  return {
    dm: vi.fn(async () => "inserted" as const),
    broadcast: vi.fn(async () => ["inserted" as const]),
    createGroup: vi.fn(async () => "inserted" as const)
  } satisfies Messenger;
}

describe("Messenger messaging adapter", () => {
  it("sends direct text through Messenger with canonical recipient and chat reference", async () => {
    const messenger = messengerDouble();
    const port = createMessengerMessagingPort(messenger);
    await port.sendDirect({
      gameId: null,
      playerId: "player-1",
      toHandle: "+15550000001",
      toChatRef: "linq-chat-1",
      text: "HELP",
      idempotencyKey: "key-1",
      system: true
    });
    expect(messenger.dm).toHaveBeenCalledWith(expect.objectContaining({
      gameId: undefined,
      to: "linq-chat-1",
      recipientHandle: "+15550000001",
      recipientPlayerId: "player-1",
      idempotencyKey: "key-1",
      system: true
    }));
  });

  it("queues first-time native group creation durably", async () => {
    const messenger = messengerDouble();
    const provider = createFakeAdapter({ env: {}, groups: true });
    const port = createMessengerMessagingPort(messenger, provider);
    const result = await port.broadcast({
      gameId: "game-1",
      gameCode: "ABC234",
      text: "The names are drawn",
      idempotencyKey: "broadcast-1",
      allowGroupCreate: true,
      recipients: [
        { playerId: "p1", handle: "+15550000001", name: "Ada" },
        { playerId: "p2", handle: "+15550000002", name: "Bea" }
      ]
    });
    expect(provider.sent).toHaveLength(0);
    expect(messenger.createGroup).toHaveBeenCalledWith(expect.objectContaining({
      gameId: "game-1",
      openingText: "The names are drawn",
      idempotencyKey: "broadcast-1"
    }));
    expect(messenger.broadcast).not.toHaveBeenCalled();
    expect(result?.groupRef).toBeNull();
  });

  it("does not create a native group for non-draw broadcasts", async () => {
    const messenger = messengerDouble();
    const provider = createFakeAdapter({ env: {}, groups: true });
    const port = createMessengerMessagingPort(messenger, provider);
    await port.broadcast({
      gameId: "game-1",
      gameCode: "ABC234",
      text: "The host cancelled",
      idempotencyKey: "broadcast-cancel",
      recipients: [{ playerId: "p1", handle: "+15550000001", name: "Ada" }]
    });
    expect(messenger.createGroup).not.toHaveBeenCalled();
    expect(messenger.broadcast).toHaveBeenCalled();
  });

  it("reuses groupRef through durable Messenger broadcast", async () => {
    const messenger = messengerDouble();
    const provider = createFakeAdapter({ env: {}, groups: true });
    const port = createMessengerMessagingPort(messenger, provider);
    await port.broadcast({
      gameId: "game-1",
      gameCode: "ABC234",
      text: "The budget changed",
      idempotencyKey: "broadcast-2",
      groupRef: "fake-group:game-1",
      recipients: [{ playerId: "p1", handle: "+15550000001", name: "Ada" }]
    });
    expect(messenger.broadcast).toHaveBeenCalledWith(expect.objectContaining({
      groupRef: "fake-group:game-1",
      idempotencyKey: "broadcast-2"
    }));
  });
});
