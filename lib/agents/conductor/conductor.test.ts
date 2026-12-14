import { describe, expect, it, vi } from "vitest";
import { assignments, games, players } from "../../db";
import { payments, polls, wishes } from "../../db";
import { MockMemoryDatabaseClient } from "../../linq/testing/memory-db";
import type { OutboundIntent } from "../../types";
import { canTransitionGame, closeDuePolls, everyoneVoted, handleEvent, recoverOpenGames, shouldAnswerGroupMessage } from "./index";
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

async function seedCompleteWish(db: MockMemoryDatabaseClient, gameId: string, playerId: string, likes = ["wool socks"]) {
  return wishes.create(
    {
      game_id: gameId,
      player_id: playerId,
      likes,
      dislikes: [],
      sizes_json: { answered: ["likes", "dislikes", "sizes", "nogos"] },
      source: "text"
    },
    db
  );
}

async function seedDrawnInterviewedGame(db: MockMemoryDatabaseClient, options: { budgetMinor?: number; currency?: string } = {}) {
  const game = await games.create(
    {
      code: "SCOUT",
      name: "MOCK scout integration",
      state: "INTERVIEWING",
      group_chat_id: "group-chat-1",
      budget_minor: options.budgetMinor ?? 2000,
      currency: options.currency ?? "gbp"
    },
    db
  );
  const joined = await seedPlayers(db, game.id, 3);
  for (const [index, player] of joined.entries()) {
    await assignments.create(
      {
        game_id: game.id,
        giver_id: player.id,
        receiver_id: joined[(index + 1) % joined.length].id,
        seed: "MOCK"
      },
      db
    );
    await seedCompleteWish(db, game.id, player.id);
  }
  return { game, joined };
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

  it("[DEMO] uses the real W4 treasurer: test payments are marked received and the game moves on", async () => {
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

    const reveal = vi.fn(async () => undefined);

    await handleEvent(
      { type: "wish.updated", game_id: game.id, player_id: joined[0].id },
      { db, outboundSend, reveal: reveal as unknown as NonNullable<Parameters<typeof handleEvent>[1]>["reveal"] }
    );

    // No one is asked to pay: every row is a paid test record and the game carries on to the reveal.
    expect(db.rows("games")[0].state).toBe("READY");
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(db.rows("payments")).toHaveLength(3);
    expect(db.rows("payments").every((row) => String(row.linq_payment_request_id).startsWith("MOCK:"))).toBe(true);
    expect(db.rows("payments").every((row) => row.status === "succeeded" && !row.checkout_url)).toBe(true);
    const treasurerIntents = outboundSend.mock.calls.map(([intent]) => intent).filter((intent) => intent.agent === "treasurer");
    expect(treasurerIntents).toHaveLength(3);
    expect(new Set(treasurerIntents.map((intent) => intent.idempotencyKey)).size).toBe(3);
    expect(
      treasurerIntents.every((intent) =>
        intent.parts.some((part) => part.type === "text" && part.value === "🧪 TEST MODE: no real money. Payment marked as received.")
      )
    ).toBe(true);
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

  it("runs Gift Scout once per active giver and sends each giver one giftscout DM with the composed bubble", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, joined } = await seedDrawnInterviewedGame(db);
    const scoutGiver = vi.fn(async (_gameId: string, giverId: string) => {
      void giverId;
      return {
        ideas: [],
        message: "Three ideas under the budget. Text STOP if you want to leave.\n1. MOCK idea, £9.00"
      };
    });
    const requestPot = vi.fn(async () => []);
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "mock-out" };
    });

    await handleEvent(
      { type: "wish.updated", game_id: game.id, player_id: joined[0].id },
      { db, scoutGiver, requestPot, outboundSend }
    );

    expect(db.rows("games")[0].state).toBe("COLLECTING");
    expect(scoutGiver).toHaveBeenCalledTimes(3);
    expect(scoutGiver.mock.calls.every((call) => call[0] === game.id)).toBe(true);
    expect(new Set(scoutGiver.mock.calls.map((call) => call[1]))).toEqual(new Set(joined.map((player) => player.id)));

    const scoutIntents = outboundSend.mock.calls.map(([intent]) => intent).filter((intent) => intent.agent === "giftscout");
    expect(scoutIntents).toHaveLength(3);
    for (const player of joined) {
      const intent = scoutIntents.find((row) => row.idempotencyKey === `game:${game.id}:giftscout:ideas:${player.id}`);
      expect(intent).toBeDefined();
      expect(intent?.chatId).toBe(player.dm_chat_id);
      expect(intent?.parts).toHaveLength(1);
      expect(intent?.parts[0]).toMatchObject({ type: "text" });
      expect(String(intent?.parts[0].value)).toContain("MOCK idea");
    }
    expect(requestPot).toHaveBeenCalledTimes(1);
  });

  it("uses the real Gift Scout by default, saving gift_ideas rows and DMing the composed bubble", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, joined } = await seedDrawnInterviewedGame(db);
    const requestPot = vi.fn(async () => []);
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "mock-out" };
    });

    await handleEvent(
      { type: "wish.updated", game_id: game.id, player_id: joined[0].id },
      { db, requestPot, outboundSend, scoutReply: async () => null }
    );

    expect(db.rows("games")[0].state).toBe("COLLECTING");
    const rows = db.rows("gift_ideas");
    expect(rows).toHaveLength(9);
    expect(rows.every((row) => row.is_mock === true)).toBe(true);
    expect(rows.every((row) => typeof row.est_price_minor === "number" && (row.est_price_minor as number) <= 2000)).toBe(true);
    for (const player of joined) {
      expect(rows.filter((row) => row.giver_id === player.id)).toHaveLength(3);
    }
    const scoutIntents = outboundSend.mock.calls.map(([intent]) => intent).filter((intent) => intent.agent === "giftscout");
    expect(scoutIntents).toHaveLength(3);
    expect(scoutIntents.every((intent) => String(intent.parts[0].value).includes("Three ideas under the budget"))).toBe(true);
    expect(scoutIntents.every((intent) => !/https?:\/\//.test(String(intent.parts[0].value)))).toBe(true);
  });

  it("continues with the other givers and the pot when one scout fails", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, joined } = await seedDrawnInterviewedGame(db);
    const scoutGiver = vi.fn(async (_gameId: string, giverId: string) => {
      if (giverId === joined[1].id) throw new Error("MOCK scout boom");
      return { ideas: [], message: "Three ideas under the budget. Text STOP if you want to leave.\n1. MOCK idea, £9.00" };
    });
    const requestPot = vi.fn(async () => []);
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "mock-out" };
    });

    await handleEvent(
      { type: "wish.updated", game_id: game.id, player_id: joined[0].id },
      { db, scoutGiver, requestPot, outboundSend }
    );

    expect(db.rows("games")[0].state).toBe("COLLECTING");
    expect(scoutGiver).toHaveBeenCalledTimes(3);
    const scoutIntents = outboundSend.mock.calls.map(([intent]) => intent).filter((intent) => intent.agent === "giftscout");
    expect(scoutIntents).toHaveLength(2);
    expect(scoutIntents.some((intent) => intent.chatId === joined[1].dm_chat_id)).toBe(false);
    expect(requestPot).toHaveBeenCalledTimes(1);
  });

  it("scouts a giver without a DM chat but does not send them an intent", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, joined } = await seedDrawnInterviewedGame(db);
    await players.update(joined[0].id, { dm_chat_id: null }, db);
    const scoutGiver = vi.fn(async (_gameId: string, giverId: string) => {
      void giverId;
      return {
        ideas: [],
        message: "Three ideas under the budget. Text STOP if you want to leave.\n1. MOCK idea, £9.00"
      };
    });
    const requestPot = vi.fn(async () => []);
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "mock-out" };
    });

    await handleEvent(
      { type: "wish.updated", game_id: game.id, player_id: joined[0].id },
      { db, scoutGiver, requestPot, outboundSend }
    );

    expect(db.rows("games")[0].state).toBe("COLLECTING");
    expect(scoutGiver).toHaveBeenCalledTimes(3);
    const scoutIntents = outboundSend.mock.calls.map(([intent]) => intent).filter((intent) => intent.agent === "giftscout");
    expect(scoutIntents).toHaveLength(2);
    expect(scoutIntents.every((intent) => intent.chatId !== null)).toBe(true);
  });

  it("skips givers who left and players without an assignment", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, joined } = await seedDrawnInterviewedGame(db);
    await players.update(joined[2].id, { state: "LEFT" }, db);
    await seedCompleteWish(db, game.id, joined[2].id);
    const scoutGiver = vi.fn(async (_gameId: string, giverId: string) => {
      void giverId;
      return {
        ideas: [],
        message: "Three ideas under the budget. Text STOP if you want to leave.\n1. MOCK idea, £9.00"
      };
    });
    const requestPot = vi.fn(async () => []);
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "mock-out" };
    });

    await handleEvent(
      { type: "wish.updated", game_id: game.id, player_id: joined[0].id },
      { db, scoutGiver, requestPot, outboundSend }
    );

    expect(db.rows("games")[0].state).toBe("COLLECTING");
    expect(scoutGiver).toHaveBeenCalledTimes(2);
    expect(scoutGiver.mock.calls.map((call) => call[1]).sort()).toEqual([joined[0].id, joined[1].id].sort());
  });

  it("does not run Gift Scout when there are no assignments", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "NOSCOUT", name: "MOCK no assignments", state: "INTERVIEWING", group_chat_id: "group-chat-1", budget_minor: 2000 },
      db
    );
    const joined = await seedPlayers(db, game.id, 3);
    for (const player of joined) await seedCompleteWish(db, game.id, player.id);
    const scoutGiver = vi.fn(async (_gameId: string, giverId: string) => {
      void giverId;
      return { ideas: [], message: "MOCK" };
    });
    const requestPot = vi.fn(async () => []);
    const outboundSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      return { status: "sent" as const, messageId: "mock-out" };
    });

    await handleEvent(
      { type: "wish.updated", game_id: game.id, player_id: joined[0].id },
      { db, scoutGiver, requestPot, outboundSend }
    );

    expect(db.rows("games")[0].state).toBe("COLLECTING");
    expect(scoutGiver).not.toHaveBeenCalled();
    expect(outboundSend.mock.calls.map(([intent]) => intent).filter((intent) => intent.agent === "giftscout")).toHaveLength(0);
  });

});

async function seedPollingGame(db: MockMemoryDatabaseClient, votes: [number, number, number], state: "POLLING" | "OPEN" = "POLLING") {
  const game = await games.create(
    { code: "VOTE", name: "MOCK early close", state, group_chat_id: "group-chat-1", budget_poll_message_id: "poll-message-1" },
    db
  );
  const joined = await seedPlayers(db, game.id, 3);
  const poll = await polls.create(
    {
      game_id: game.id,
      purpose: "budget",
      linq_message_id: "poll-message-1",
      options_json: [
        { option_id: "opt-10", text: "$10", votes: votes[0] },
        { option_id: "opt-20", text: "$20", votes: votes[1] },
        { option_id: "opt-30", text: "$30", votes: votes[2] }
      ],
      // Far future: vote-event tests exercise the everyone-voted close path, not
      // the expiry close. Overdue-poll tests seed their own past closes_at.
      closes_at: "2099-12-12T11:00:00.000Z"
    },
    db
  );
  return { game, joined, poll };
}

function mockOutboundSend() {
  return vi.fn(async (_intent: OutboundIntent) => {
    void _intent;
    return { status: "sent" as const, messageId: "mock-out" };
  });
}

function sentTexts(outboundSend: ReturnType<typeof mockOutboundSend>): string[] {
  return outboundSend.mock.calls.map(([intent]) => String(intent.parts[0]?.value));
}

describe("[MOCK] Conductor instant budget poll", () => {
  it("logs and keeps the game OPEN when createPoll throws, then recoverOpenGames moves it to POLLING", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "FAIL", name: "MOCK poll failure", state: "OPEN" }, db);
    const joined = await seedPlayers(db, game.id);
    const createGameChat = vi.fn(async () => "group-chat-1");
    const failingPoll = vi.fn(async (): Promise<{ messageId: string; optionIds: string[] }> => {
      const error = new Error("MOCK linq down");
      error.name = "LinqError";
      throw error;
    });
    const outboundSend = mockOutboundSend();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      await expect(
        handleEvent(
          { type: "player.joined", game_id: game.id, player_id: joined[2].id },
          { db, createGameChat, createPoll: failingPoll, outboundSend }
        )
      ).resolves.toBeUndefined();

      expect(failingPoll).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(expect.stringContaining("conductor.budgetPoll failed"));
      expect(consoleError).toHaveBeenCalledWith(expect.stringContaining(`game=${game.id} reason=LinqError`));
      expect(db.rows("games")[0]).toMatchObject({ state: "OPEN", group_chat_id: "group-chat-1" });
      expect(db.rows("polls")).toHaveLength(0);

      const createPoll = vi.fn(async () => ({ messageId: "poll-message-1", optionIds: ["opt-10", "opt-20", "opt-30"] }));
      const recovered = await recoverOpenGames({ db, createGameChat, createPoll, outboundSend });

      expect(recovered).toBe(1);
      expect(createGameChat).toHaveBeenCalledTimes(1);
      expect(createPoll).toHaveBeenCalledWith("group-chat-1", copy.pollIntro, ["$10", "$20", "$30"], { skipQuestion: true });
      expect(db.rows("games")[0]).toMatchObject({
        state: "POLLING",
        group_chat_id: "group-chat-1",
        budget_poll_message_id: "poll-message-1"
      });
      expect(db.rows("polls")).toHaveLength(1);
    } finally {
      consoleError.mockRestore();
    }
  });

  it("reuses a partially created group instead of creating a duplicate during recovery", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "PARTIAL", name: "MOCK partial group", state: "OPEN" }, db);
    const joined = await seedPlayers(db, game.id);
    const createPoll = vi.fn(async () => ({ messageId: "poll-message-1", optionIds: ["opt-10", "opt-20", "opt-30"] }));
    const outboundSend = mockOutboundSend();
    const createGameChat = vi.fn(async () => {
      // Simulate a crash after the provider create and local group id write, but before
      // the caller continued to the budget poll. The group id is the recovery anchor.
      await games.update(game.id, { group_chat_id: "group-partial" }, db);
      throw new Error("MOCK crashed after group creation");
    });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      await handleEvent(
        { type: "player.joined", game_id: game.id, player_id: joined[2].id },
        { db, createGameChat, createPoll, outboundSend }
      );
      expect(db.rows("games")[0]).toMatchObject({ state: "OPEN", group_chat_id: "group-partial" });
      expect(db.rows("polls")).toHaveLength(0);

      const recovered = await recoverOpenGames({ db, createGameChat, createPoll, outboundSend });

      expect(recovered).toBe(1);
      expect(createGameChat).toHaveBeenCalledTimes(1);
      expect(createPoll).toHaveBeenCalledWith("group-partial", copy.pollIntro, ["$10", "$20", "$30"], { skipQuestion: true });
      expect(sentTexts(outboundSend)).toContain(copy.groupOpening);
      expect(db.rows("games")[0]).toMatchObject({
        state: "POLLING",
        group_chat_id: "group-partial",
        budget_poll_message_id: "poll-message-1"
      });
    } finally {
      consoleError.mockRestore();
    }
  });

  it("everyoneVoted needs at least one vote per active player", () => {
    const poll = (votes: number[]) => ({
      options_json: votes.map((count, index) => ({ option_id: `opt-${index}`, text: `$${(index + 1) * 10}`, votes: count }))
    });
    expect(everyoneVoted(poll([0, 2, 1]), 3)).toBe(true);
    expect(everyoneVoted(poll([1, 1, 1]), 3)).toBe(true);
    expect(everyoneVoted(poll([2, 2, 0]), 3)).toBe(true);
    expect(everyoneVoted(poll([0, 2, 0]), 3)).toBe(false);
    expect(everyoneVoted(poll([0, 0, 0]), 3)).toBe(false);
    expect(everyoneVoted(poll([]), 3)).toBe(false);
    expect(everyoneVoted(poll([1, 0, 0]), 0)).toBe(false);
    expect(everyoneVoted(poll([1, 0, 0]), -1)).toBe(false);
  });

  it("leaves the poll open when only 2 of 3 players have voted", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, joined, poll } = await seedPollingGame(db, [0, 2, 0]);
    const outboundSend = mockOutboundSend();
    const startInterview = vi.fn(async () => []);

    await handleEvent(
      { type: "poll.vote", game_id: game.id, poll_id: poll.id, option_id: "opt-20", player_id: joined[1].id, op: "add" },
      { db, outboundSend, startInterview }
    );

    expect(db.rows("games")[0].state).toBe("POLLING");
    expect(db.rows("polls")[0].result_option_id ?? null).toBeNull();
    expect(db.rows("assignments")).toHaveLength(0);
    expect(outboundSend).not.toHaveBeenCalled();
    expect(startInterview).not.toHaveBeenCalled();
  });

  it("closes the poll, draws and starts interviews as soon as all 3 players have voted", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, joined, poll } = await seedPollingGame(db, [0, 2, 1]);
    const outboundSend = mockOutboundSend();
    const startInterview = vi.fn(async () => []);

    await handleEvent(
      { type: "poll.vote", game_id: game.id, poll_id: poll.id, option_id: "opt-30", player_id: joined[2].id, op: "add" },
      { db, outboundSend, startInterview }
    );

    expect(db.rows("polls").find((row) => row.id === poll.id)).toMatchObject({ result_option_id: "opt-20" });
    expect(db.rows("games")[0]).toMatchObject({ budget_minor: 2000, state: "INTERVIEWING" });
    expect(db.rows("assignments")).toHaveLength(3);
    const texts = sentTexts(outboundSend);
    expect(texts).toContain(copy.pollClosed);
    expect(texts).toContain(copy.namesDrawn);
    expect(startInterview).toHaveBeenCalledTimes(3);
    expect(new Set(startInterview.mock.calls.map((call: unknown[]) => call[1]))).toEqual(new Set(joined.map((player) => player.id)));

    const closed = await closeDuePolls({
      db,
      now: () => new Date("2026-12-12T11:01:00.000Z"),
      outboundSend,
      startInterview
    });
    expect(closed).toBe(0);
    expect(db.rows("assignments")).toHaveLength(3);
  });

  it("ignores votes when the game is not POLLING", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, joined, poll } = await seedPollingGame(db, [1, 1, 1], "OPEN");
    const outboundSend = mockOutboundSend();
    const startInterview = vi.fn(async () => []);

    await handleEvent(
      { type: "poll.vote", game_id: game.id, poll_id: poll.id, option_id: "opt-10", player_id: joined[0].id, op: "add" },
      { db, outboundSend, startInterview }
    );

    expect(db.rows("games")[0].state).toBe("OPEN");
    expect(db.rows("polls")[0].result_option_id ?? null).toBeNull();
    expect(db.rows("assignments")).toHaveLength(0);
    expect(outboundSend).not.toHaveBeenCalled();
  });

  it("ignores votes on a budget poll that is already closed", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, joined, poll } = await seedPollingGame(db, [1, 1, 1]);
    await polls.update(poll.id, { result_option_id: "opt-10" }, db);
    const outboundSend = mockOutboundSend();
    const startInterview = vi.fn(async () => []);

    await handleEvent(
      { type: "poll.vote", game_id: game.id, poll_id: poll.id, option_id: "opt-30", player_id: joined[2].id, op: "add" },
      { db, outboundSend, startInterview }
    );

    expect(db.rows("games")[0].state).toBe("POLLING");
    expect(db.rows("polls")[0].result_option_id).toBe("opt-10");
    expect(db.rows("assignments")).toHaveLength(0);
    expect(outboundSend).not.toHaveBeenCalled();
  });

  it("does not close twice when a second all-voted vote arrives", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, joined, poll } = await seedPollingGame(db, [0, 2, 1]);
    const outboundSend = mockOutboundSend();
    const startInterview = vi.fn(async () => []);
    const vote = { type: "poll.vote", game_id: game.id, poll_id: poll.id, option_id: "opt-20", player_id: joined[0].id, op: "add" } as const;

    await handleEvent(vote, { db, outboundSend, startInterview });
    const sendsAfterFirst = outboundSend.mock.calls.length;
    await handleEvent(vote, { db, outboundSend, startInterview });

    expect(db.rows("games")[0].state).toBe("INTERVIEWING");
    expect(db.rows("assignments")).toHaveLength(3);
    expect(startInterview).toHaveBeenCalledTimes(3);
    expect(outboundSend).toHaveBeenCalledTimes(sendsAfterFirst);
    expect(sentTexts(outboundSend).filter((text) => text === copy.pollClosed)).toHaveLength(1);
  });
});
