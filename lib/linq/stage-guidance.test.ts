import { describe, expect, it, vi } from "vitest";
import { copy, dmStageCopy } from "../agents/conductor/copy";
import { games, players } from "../db";
import type { GameState, InternalEvent, OutboundIntent } from "../types";
import { processWebhookPayload, type ProcessWebhookDependencies } from "./processor";
import { MockMemoryDatabaseClient } from "./testing/memory-db";

function inboundText(text: string, eventId: string) {
  return {
    api_version: "v3",
    webhook_version: "2026-02-03",
    event_type: "message.received",
    event_id: eventId,
    created_at: new Date().toISOString(),
    data: {
      id: `message-${eventId}`,
      chat: { id: "dm-stage", is_group: false },
      sender_handle: { handle: "+15550000001" },
      parts: [{ type: "text", value: text }]
    }
  };
}

async function fixture(state: GameState) {
  const db = new MockMemoryDatabaseClient();
  const game = await games.create({ code: "STAGE", name: "MOCK stage", state }, db);
  const player = await players.create(
    {
      game_id: game.id,
      handle: "+15550000001",
      display_name: "Mock Player",
      dm_chat_id: "dm-stage",
      state: "CONSENTED",
      joined_via: "manual"
    },
    db
  );
  const outboundSend = vi.fn(async (intent: OutboundIntent) => {
    void intent;
    return { status: "sent" as const, messageId: "stage-out" };
  });
  const interviewer = vi.fn(async () => ({ profile: null, intents: [] }));
  const conductorEvents: InternalEvent[] = [];
  const deps: ProcessWebhookDependencies = {
    db,
    outboundSend,
    interviewer: interviewer as never,
    conductor: async (event) => {
      conductorEvents.push(event);
    },
    track: vi.fn(),
    demoMode: true
  };
  return { db, game, player, outboundSend, interviewer, conductorEvents, deps };
}

describe("[MOCK] stage-aware DM guidance", () => {
  it.each(["OPEN", "POLLING", "LOCKED", "DRAWN", "COLLECTING", "READY", "REVEALED"] as const)(
    "answers casual DMs in %s with the current stage instead of starting the wish interview",
    async (state) => {
      const { game, player, outboundSend, interviewer, conductorEvents, deps } = await fixture(state);

      await processWebhookPayload(inboundText("hello, what do I do now?", `evt-${state.toLowerCase()}`), deps);

      expect(interviewer).not.toHaveBeenCalled();
      expect(outboundSend).toHaveBeenCalledTimes(1);
      const intent = outboundSend.mock.calls[0][0];
      expect(intent).toMatchObject({ gameId: game.id, chatId: "dm-stage", agent: "conductor" });
      expect(String(intent.parts[0].value)).toBe(dmStageCopy(state));
      expect(intent.idempotencyKey).toBe(`game:${game.id}:conductor:dm-stage:${player.id}:message-evt-${state.toLowerCase()}`);
      expect(conductorEvents.map((event) => event.type)).toEqual(["player.dm"]);
    }
  );

  it("still runs the interviewer once the game is INTERVIEWING", async () => {
    const { outboundSend, interviewer, conductorEvents, deps } = await fixture("INTERVIEWING");

    await processWebhookPayload(inboundText("socks", "evt-interviewing"), deps);

    expect(interviewer).toHaveBeenCalledTimes(1);
    expect(outboundSend).not.toHaveBeenCalled();
    expect(conductorEvents.map((event) => event.type)).toEqual(["player.dm", "wish.updated"]);
  });

  it("tells a polling player exactly what to do and when the draw happens", () => {
    expect(dmStageCopy("POLLING")).toBe(
      "We're at the budget-vote stage: vote once in the group poll. Voting closes 10 minutes after it opens; the draw happens as soon as everyone has voted."
    );
    expect(copy.joinNextSteps).toContain("Nothing to reply yet");
  });
});
