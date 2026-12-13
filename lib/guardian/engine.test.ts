import { describe, expect, it } from "vitest";
import { createConversationEngine } from "../engine/engine";
import { InMemoryConversationStore } from "../engine/memory-store";
import type { IdPort } from "../engine/ports";
import type { BroadcastRequest, DirectMessageRequest } from "../engine/types";
import { createEngineGuardian } from "./engine";

class TestIds implements IdPort {
  private counter = 0;
  id(kind: string): string {
    this.counter += 1;
    return `${kind}-${this.counter}`;
  }
  gameCode(): string {
    this.counter += 1;
    return `GAME${this.counter}`.padEnd(6, "A").slice(0, 6);
  }
}

describe("engine Guardian adapter", () => {
  it("screens draw fan-out and blocks outbound text when context is unsafe", async () => {
    const store = new InMemoryConversationStore();
    const direct: DirectMessageRequest[] = [];
    const broadcasts: BroadcastRequest[] = [];
    const engine = createConversationEngine({
      store,
      guardian: createEngineGuardian(),
      messaging: {
        capabilities: { groups: false, maxGroupSize: 0 },
        sendDirect: async (message) => { direct.push(message); },
        broadcast: async (message) => { broadcasts.push(message); }
      },
      ids: new TestIds(),
      clock: { now: () => new Date("2026-12-01T12:00:00.000Z") }
    });

    await engine.handleInbound({ handle: "+15550000001", text: "JOIN" });
    await engine.handleInbound({ handle: "+15550000001", text: "Harriet" });
    const game = [...store.games.values()][0];
    for (const [handle, name] of [["+15550000002", "Alice"], ["+15550000003", "Bob"]] as const) {
      await engine.handleInbound({ handle, text: `JOIN ${game.code}` });
      await engine.handleInbound({ handle, text: name });
    }
    direct.length = 0;
    await engine.handleInbound({ handle: "+15550000001", text: "DRAW" });

    expect((await store.getGame(game.id))?.state).toBe("DRAWN");
    expect(direct.filter((message) => message.idempotencyKey.includes(":assignment:"))).toHaveLength(3);
    expect(broadcasts.at(-1)?.text).toContain("names are drawn");
  });

  it("still permits compliance messages outside a game context", async () => {
    const store = new InMemoryConversationStore();
    const direct: DirectMessageRequest[] = [];
    const engine = createConversationEngine({
      store,
      guardian: createEngineGuardian(),
      messaging: {
        capabilities: { groups: false, maxGroupSize: 0 },
        sendDirect: async (message) => { direct.push(message); },
        broadcast: async () => undefined
      },
      ids: new TestIds()
    });
    await engine.handleInbound({ handle: "+15550000001", text: "STOP" });
    expect(direct).toHaveLength(1);
    expect(direct[0].text).toContain("opted out");
  });
});
