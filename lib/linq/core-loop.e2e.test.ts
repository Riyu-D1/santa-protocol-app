import { describe, expect, it, vi } from "vitest";
import { handleEvent, closeDuePolls, type ConductorDependencies } from "../agents/conductor";
import { markDemoPaid } from "../agents/treasurer";
import { games, payments, players } from "../db";
import type { InternalEvent, OutboundIntent } from "../types";
import type { LinqClient } from "./client";
import { createGameChat } from "./groups";
import { send } from "./outbound";
import { createPoll } from "./polls";
import { processWebhookPayload } from "./processor";
import { MockMemoryDatabaseClient } from "./testing/memory-db";

function messagePayload(input: { eventId: string; messageId: string; chatId: string; group?: boolean; handle: string; text: string }) {
  return {
    event_type: "message.received",
    event_id: input.eventId,
    data: {
      id: input.messageId,
      chat: { id: input.chatId, is_group: input.group === true },
      sender_handle: { handle: input.handle },
      parts: [{ type: "text", value: input.text }]
    }
  };
}

describe("[MOCK] temporary end-to-end W1 loop", () => {
  it("runs join, poll, draw, interviews, demo payments and reveal through real integrations", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://example.com";
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "E2E", name: "MOCK e2e", state: "OPEN", is_demo: true, budget_minor: 3000 }, db);
    const sent: Array<{ chatId: string; intent?: OutboundIntent; message: unknown }> = [];
    let messageCounter = 0;
    const linq: Pick<LinqClient, "createChat" | "updateChat" | "sendMessage" | "createPoll" | "getPoll"> = {
      createChat: vi.fn(async () => ({ chatId: "group-e2e", messageId: "group-opening-message" })),
      updateChat: vi.fn(async () => undefined),
      sendMessage: vi.fn(async (chatId: string, message: unknown) => {
        sent.push({ chatId, message });
        messageCounter += 1;
        return { messageId: `linq-out-${messageCounter}` };
      }),
      createPoll: vi.fn(async () => ({ messageId: "poll-e2e", optionIds: ["opt-10", "opt-20", "opt-30"] })),
      getPoll: vi.fn(async () => [
        { option_id: "opt-10", votes: 0 },
        { option_id: "opt-20", votes: 3 },
        { option_id: "opt-30", votes: 0 }
      ])
    };
    const outboundSend = async (intent: OutboundIntent) => send(intent, { db, linq, flush: true });
    const reply = vi.fn(async () => ({
      text: "The poll closes at the deadline. Text STOP to leave.",
      telemetry: {
        provider: "nebius" as const,
        model: "mock-nebius",
        latencyMs: 10,
        tokensPerSec: 10,
        promptTokens: 1,
        completionTokens: 1,
        at: new Date().toISOString()
      }
    }));
    const conductorDeps: ConductorDependencies = {
      db,
      outboundSend,
      reply,
      createGameChat: (gameId, playerIds, openingText) =>
        createGameChat(gameId, playerIds, openingText, { db, linq, fromNumber: "+15550000000" }),
      createPoll: (chatId, question, options, deps) => createPoll(chatId, question, options, { linq, skipQuestion: deps?.skipQuestion })
    };
    const conductor = (event: InternalEvent) => handleEvent(event, conductorDeps);
    const processorDeps = {
      db,
      conductor,
      outboundSend,
      track: vi.fn(),
      demoMode: true,
      linq
    };

    const handles = ["+15550000001", "+15550000002", "+15550000003"];
    for (const [index, handle] of handles.entries()) {
      await processWebhookPayload(
        messagePayload({
          eventId: `join-${index}`,
          messageId: `join-message-${index}`,
          chatId: `dm-${index}`,
          handle,
          text: "JOIN E2E"
        }),
        processorDeps
      );
    }

    let currentGame = await games.getById(game.id, db);
    expect(currentGame).toMatchObject({ state: "POLLING", group_chat_id: "group-e2e" });
    expect(db.rows("polls")).toHaveLength(1);

    await closeDuePolls({ ...conductorDeps, now: () => new Date(Date.now() + 11 * 60_000) });
    currentGame = await games.getById(game.id, db);
    expect(currentGame?.state).toBe("INTERVIEWING");
    expect(db.rows("assignments")).toHaveLength(3);

    const answers = [
      "I love wool jumpers and dark chocolate",
      "I hate scented candles",
      "medium, colour navy",
      "No gift cards"
    ];
    const roster = await players.listByGame(game.id, db);
    for (const [playerIndex, player] of roster.entries()) {
      for (const [answerIndex, answer] of answers.entries()) {
        await processWebhookPayload(
          messagePayload({
            eventId: `dm-${playerIndex}-${answerIndex}`,
            messageId: `dm-message-${playerIndex}-${answerIndex}`,
            chatId: player.dm_chat_id ?? `dm-${playerIndex}`,
            handle: player.handle,
            text: answer
          }),
          processorDeps
        );
      }
    }

    currentGame = await games.getById(game.id, db);
    expect(currentGame?.state).toBe("COLLECTING");
    const potRows = await payments.listByGame(game.id, db);
    expect(potRows).toHaveLength(3);

    for (const payment of potRows) {
      await markDemoPaid(payment.id, {
        client: db,
        demoMode: true,
        notifyConductor: (event) => handleEvent(event, conductorDeps)
      });
    }

    currentGame = await games.getById(game.id, db);
    expect(currentGame?.state).toBe("REVEALED");
    expect(sent.some((row) => row.chatId === "group-e2e" && typeof row.message === "object" && row.message !== null && "effect" in row.message)).toBe(true);
    expect(db.rows("outbox").filter((row) => String(row.idempotency_key).includes(":santa:share:"))).toHaveLength(3);
  });
});
