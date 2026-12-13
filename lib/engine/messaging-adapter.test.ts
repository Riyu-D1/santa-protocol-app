import { describe, expect, it } from "vitest";
import { createFakeMessagingProvider } from "../messaging/fake";
import { createProviderMessagingPort } from "./messaging-adapter";

describe("provider messaging adapter", () => {
  it("creates a provider-neutral group once and reuses groupRef", async () => {
    const provider = createFakeMessagingProvider({ env: { FAKE_NATIVE_GROUPS: "true" } });
    const port = createProviderMessagingPort(provider);
    const first = await port.broadcast({
      gameId: "game-1",
      gameCode: "ABC234",
      text: "The names are drawn",
      idempotencyKey: "broadcast-1",
      recipients: [
        { playerId: "p1", handle: "+15550000001", name: "Ada" },
        { playerId: "p2", handle: "+15550000002", name: "Bea" }
      ]
    });
    expect(first?.groupRef).toBe("fake-group:game-1");
    expect(provider.sent.filter((message) => message.kind === "group")).toHaveLength(1);

    await port.broadcast({
      gameId: "game-1",
      gameCode: "ABC234",
      text: "The budget changed",
      idempotencyKey: "broadcast-2",
      groupRef: first?.groupRef,
      recipients: [
        { playerId: "p1", handle: "+15550000001", name: "Ada" },
        { playerId: "p2", handle: "+15550000002", name: "Bea" }
      ]
    });
    expect(provider.sent.filter((message) => message.kind === "group")).toHaveLength(2);
    expect(provider.sent[1].chatId).toBe("fake-group:game-1");
  });

  it("fans out direct sends when groups are unsupported", async () => {
    const provider = createFakeMessagingProvider({ env: { FAKE_NATIVE_GROUPS: "false" } });
    const port = createProviderMessagingPort(provider);
    const result = await port.broadcast({
      gameId: "game-1",
      gameCode: "ABC234",
      text: "The names are drawn",
      idempotencyKey: "broadcast-1",
      recipients: [
        { playerId: "p1", handle: "+15550000001", name: "Ada" },
        { playerId: "p2", handle: "+15550000002", name: "Bea" }
      ]
    });
    expect(result?.groupRef).toBe("fake-fanout:game-1");
    expect(provider.sent.every((message) => message.fanout)).toBe(true);
    expect(provider.sent.map((message) => message.to)).toEqual(["+15550000001", "+15550000002"]);
  });
});
