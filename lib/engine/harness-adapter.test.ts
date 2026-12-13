import { describe, expect, it } from "vitest";
import type { EnginePort } from "../../tests/harness/ports";
import { ConversationEngineHarnessAdapter, type HarnessInboundEvent } from "./harness-adapter";

const HOST = "+15550000001";
const BELLE = "+15550000002";
const CHRIS = "+15550000003";

function sender() {
  const sent: Array<{ to: string; text: string; idempotencyKey: string }> = [];
  return {
    sent,
    async sendText(to: string, text: string, idempotencyKey: string) {
      sent.push({ to, text, idempotencyKey });
    }
  };
}

let counter = 0;
function event(from: string, text: string): HarnessInboundEvent {
  counter += 1;
  return { eventId: `event-${counter}`, messageId: `message-${counter}`, from, text, kind: "dm" };
}

async function threePlayerWorld() {
  const provider = sender();
  const engine = new ConversationEngineHarnessAdapter(provider);
  await engine.handleInbound(event(HOST, "JOIN"));
  await engine.handleInbound(event(HOST, "Harriet"));
  const code = engine.allGames()[0].code;
  for (const [handle, name] of [[BELLE, "Belle"], [CHRIS, "Chris"]] as const) {
    await engine.handleInbound(event(handle, `JOIN ${code}`));
    await engine.handleInbound(event(handle, name));
  }
  return { provider, engine, code };
}

describe("quality-harness structural adapter", () => {
  it("exposes handle-based snapshots and completes a draw", async () => {
    const { engine, code } = await threePlayerWorld();
    const port: EnginePort = engine;
    await port.handleInbound(event(HOST, "go ahead"));
    const game = engine.gameByCode(code);
    expect(game?.state).toBe("DRAWN");
    expect(game?.assignments).toHaveLength(3);
    expect(game?.assignments.every((assignment) => assignment.giver !== assignment.receiver)).toBe(true);
    expect(game?.assignments.every((assignment) => assignment.giver.startsWith("+1555") && assignment.receiver.startsWith("+1555"))).toBe(true);
  });

  it("does not create stray games for unknown text", async () => {
    const provider = sender();
    const engine = new ConversationEngineHarnessAdapter(provider);
    await engine.handleInbound(event("+15550000009", "hi"));
    expect(engine.allGames()).toHaveLength(0);
    expect(provider.sent).toHaveLength(1);
  });

  it("keeps a stopped player in the game and suppresses further sends", async () => {
    const { provider, engine, code } = await threePlayerWorld();
    await engine.handleInbound(event(BELLE, "STOP"));
    expect(engine.isOptedOut(BELLE)).toBe(true);
    expect(engine.gameByCode(code)?.players.find((player) => player.handle === BELLE)?.state).not.toBe("left");
    const count = provider.sent.length;
    await engine.handleInbound(event(BELLE, "STATUS"));
    expect(provider.sent.length).toBe(count);
  });
});
