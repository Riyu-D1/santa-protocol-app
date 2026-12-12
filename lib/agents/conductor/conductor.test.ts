import { describe, expect, it, vi } from "vitest";
import { games, players } from "../../db";
import { payments, polls, wishes } from "../../db";
import { MockMemoryDatabaseClient } from "../../linq/testing/memory-db";
import type { OutboundIntent } from "../../types";
import { canTransitionGame, closeDuePolls, handleEvent, shouldAnswerGroupMessage } from "./index";
import { copy } from "./copy";

async function seedPlayers(db: MockMemoryDatabaseClient, gameId: string, count = 3) {
  const created = [];
  for (let index = 0; index < count; index += 1) {
    created.push(
      await players.create(
        {
          game_id: gameId,
          handle: `+1555000000${index}`,
          display_name: `Mock Player ${index}`,
          dm_chat_id: `dm-${index}`,
          state: "CONSENTED",
          joined_via: "manual"
        },
        db
      )
    );
  }
  return created;
}

describe("[MOCK] Conductor state machine", () => {
  it("only permits forward game transitions", () => {
    expect(canTransitionGame("OPEN", "POLLING")).toBe(true);
    expect(canTransitionGame("POLLING", "OPEN")).toBe(false);
    expect(canTransitionGame("READY", "READY")).toBe(false);
  });

  it("creates the group and budget poll when the third player joins", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "COND", name: "MOCK conductor", state: "OPEN" }, db);
    const joined = await seedPlayers(db, game.id);
    const createGameChat = vi.fn(async () => "group-chat-1");
    const createPoll = vi.fn(async () => ({ messageId: "poll-message-1", optionIds: ["opt-10", "opt-20", "opt-30"] }));
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "mock-out" };
    });

    await handleEvent(
      { type: "player.joined", game_id: game.id, player_id: joined[2].id },
      { db, createGameChat, createPoll, outboundSend }
    );

    expect(createGameChat).toHaveBeenCalledWith(
      game.id,
      expect.arrayContaining(joined.map((player) => player.id)),
      copy.groupOpening,
      { db }
    );
    expect(createPoll).toHaveBeenCalledWith("group-chat-1", copy.pollIntro, ["$10", "$20", "$30"], { skipQuestion: true });
    expect(outboundSend).toHaveBeenCalledTimes(1);
    expect(outboundSend.mock.calls[0][0].chatId).toBe("group-chat-1");
    expect(db.rows("games")[0]).toMatchObject({ state: "POLLING", group_chat_id: "group-chat-1" });
    expect(db.rows("polls")).toHaveLength(1);
    expect(db.rows("polls")[0].options_json).toHaveLength(3);
  });

  it("draws once, announces no pairs and starts interviews", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "DRAW", name: "MOCK draw", state: "LOCKED", group_chat_id: "group-chat-1" },
      db
    );
    const joined = await seedPlayers(db, game.id);
    const draw = vi.fn(() => ({
      seed: "mock-seed",
      pairs: [
        { giver: joined[0].id, receiver: joined[1].id },
        { giver: joined[1].id, receiver: joined[2].id },
        { giver: joined[2].id, receiver: joined[0].id }
      ]
    }));
    const startInterview = vi.fn(async () => []);
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "mock-out" };
    });

    const event = { type: "game.locked", game_id: game.id } as const;
    await handleEvent(event, { db, draw, startInterview, outboundSend });
    await handleEvent(event, { db, draw, startInterview, outboundSend });

    expect(draw).toHaveBeenCalledTimes(1);
    expect(db.rows("assignments")).toHaveLength(3);
    expect(db.rows("games")[0].state).toBe("INTERVIEWING");
    expect(startInterview).toHaveBeenCalledTimes(3);
    expect(outboundSend).toHaveBeenCalledTimes(2);
    expect(String(outboundSend.mock.calls[0][0].parts[0].value)).not.toContain(joined[0].display_name);
  });

  it("moves to READY when all pot payments succeed and hands off to Santa", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "PAY", name: "MOCK payments", state: "COLLECTING", group_chat_id: "group-chat-1" },
      db
    );
    const joined = await seedPlayers(db, game.id, 3);
    for (const player of joined) {
      await payments.create(
        {
          game_id: game.id,
          player_id: player.id,
          purpose: "pot",
          amount_minor: 1000,
          currency: "usd",
          status: "succeeded"
        },
        db
      );
    }
    const reveal = vi.fn(async () => undefined);
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "mock-out" };
    });

    await handleEvent(
      { type: "payment.succeeded", game_id: game.id, player_id: joined[0].id, payment_id: "payment-id" },
      { db, reveal, outboundSend }
    );

    expect(db.rows("games")[0].state).toBe("READY");
    expect(db.rows("players").find((row) => row.id === joined[0].id)?.state).toBe("PAID");
    expect(reveal).toHaveBeenCalledWith(game.id, { db, send: outboundSend });
  });

  it("uses the Nebius reply hot path for generated group replies and reports telemetry", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "HOT", name: "MOCK hot path", state: "OPEN", group_chat_id: "group-chat-1" },
      db
    );
    const [sender] = await seedPlayers(db, game.id, 1);
    const telemetry = {
      provider: "nebius" as const,
      model: "mock-nebius-model",
      latencyMs: 420,
      tokensPerSec: 55,
      promptTokens: 20,
      completionTokens: 10,
      at: new Date().toISOString()
    };
    const reply = vi.fn(async () => ({ text: "The poll closes at the deadline. Text STOP to leave.", telemetry }));
    const onTelemetry = vi.fn();
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "mock-out" };
    });

    expect(shouldAnswerGroupMessage("When does the poll close?")).toBe(true);
    await handleEvent(
      {
        type: "group.message",
        game_id: game.id,
        chat_id: "group-chat-1",
        sender_player_id: sender.id,
        text: "When does the poll close?"
      },
      { db, reply, onTelemetry, outboundSend }
    );

    expect(reply).toHaveBeenCalledTimes(1);
    expect(onTelemetry).toHaveBeenCalledWith(telemetry);
    expect(outboundSend).toHaveBeenCalledTimes(1);
    expect(outboundSend.mock.calls[0][0].parts[0].value).toContain("poll closes");
  });

  it("closes a due budget poll, stores the result and locks the game", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "POLL", name: "MOCK poll", state: "POLLING", group_chat_id: "group-chat-1" },
      db
    );
    await seedPlayers(db, game.id, 3);
    const poll = await polls.create(
      {
        game_id: game.id,
        purpose: "budget",
        linq_message_id: "poll-message-1",
        options_json: [
          { option_id: "opt-10", text: "$10", votes: 0 },
          { option_id: "opt-20", text: "$20", votes: 2 },
          { option_id: "opt-30", text: "$30", votes: 1 }
        ],
        closes_at: "2026-12-12T11:00:00.000Z"
      },
      db
    );
    const outboundSend = vi.fn(async (_intent: import("../../types").OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "mock-out" };
    });
    const startInterview = vi.fn(async () => []);

    const closed = await closeDuePolls({
      db,
      now: () => new Date("2026-12-12T11:01:00.000Z"),
      outboundSend,
      startInterview
    });

    expect(closed).toBe(1);
    expect(db.rows("polls").find((row) => row.id === poll.id)).toMatchObject({ result_option_id: "opt-20" });
    expect(db.rows("games")[0]).toMatchObject({ budget_minor: 2000 });
    expect(db.rows("games")[0].state).toBe("INTERVIEWING");
    expect(db.rows("assignments")).toHaveLength(3);
  });

  it("delivers real W3 interviewer intents through the W1 outbound dependency", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "INTG", name: "MOCK interviewer integration", state: "DRAWN", group_chat_id: "group-chat-1" },
      db
    );
    await seedPlayers(db, game.id, 3);
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "mock-out" };
    });

    await handleEvent({ type: "game.drawn", game_id: game.id }, { db, outboundSend });

    expect(outboundSend).toHaveBeenCalledTimes(7);
    const interviewerIntents = outboundSend.mock.calls.map(([intent]) => intent).filter((intent) => intent.agent === "interviewer");
    expect(interviewerIntents).toHaveLength(6);
    expect(db.rows("agent_runs")).toHaveLength(3);
  });

  it("uses the real W4 treasurer in demo mode and sends one pot request per player", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      {
        code: "POTG",
        name: "MOCK pot integration",
        state: "INTERVIEWING",
        group_chat_id: "group-chat-1",
        budget_minor: 3000,
        is_demo: true
      },
      db
    );
    const joined = await seedPlayers(db, game.id, 3);
    for (const player of joined) {
      await wishes.create(
        {
          game_id: game.id,
          player_id: player.id,
          likes: ["books"],
          dislikes: [],
          sizes_json: { answered: ["likes", "dislikes", "sizes", "nogos"] },
          source: "text"
        },
        db
      );
    }
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "mock-out" };
    });

    await handleEvent(
      { type: "wish.updated", game_id: game.id, player_id: joined[0].id },
      { db, outboundSend }
    );

    expect(db.rows("games")[0].state).toBe("COLLECTING");
    expect(db.rows("payments")).toHaveLength(3);
    expect(db.rows("payments").every((row) => String(row.linq_payment_request_id).startsWith("MOCK:"))).toBe(true);
    const treasurerIntents = outboundSend.mock.calls.map(([intent]) => intent).filter((intent) => intent.agent === "treasurer");
    expect(treasurerIntents).toHaveLength(3);
    expect(new Set(treasurerIntents.map((intent) => intent.idempotencyKey)).size).toBe(3);
  });

  it("moves from COLLECTING to READY when Treasurer reports all demo payments paid", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "DREADY", name: "MOCK demo ready", state: "COLLECTING", group_chat_id: "group-chat-1" },
      db
    );
    const reveal = vi.fn(async () => undefined);
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "mock-out" };
    });

    await handleEvent(
      { type: "game.ready_to_reveal", game_id: game.id },
      { db, reveal, outboundSend }
    );

    expect(db.rows("games")[0].state).toBe("READY");
    expect(outboundSend).toHaveBeenCalledTimes(1);
    expect(reveal).toHaveBeenCalledWith(game.id, { db, send: outboundSend });
  });

  it("stays INTERVIEWING when a wish row exists but the interview is incomplete", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "INCOMP", name: "MOCK incomplete wishes", state: "INTERVIEWING", group_chat_id: "group-chat-1" },
      db
    );
    const joined = await seedPlayers(db, game.id, 3);
    for (const player of joined) {
      await wishes.create(
        {
          game_id: game.id,
          player_id: player.id,
          likes: ["books"],
          dislikes: [],
          sizes_json: { answered: ["likes"] },
          source: "text"
        },
        db
      );
    }

    await handleEvent(
      { type: "wish.updated", game_id: game.id, player_id: joined[0].id },
      { db, requestPot: vi.fn(async () => []), outboundSend: vi.fn(async () => ({ status: "sent" as const })) }
    );

    expect(db.rows("games")[0].state).toBe("INTERVIEWING");
    expect(db.rows("payments")).toHaveLength(0);
  });

});
