import { describe, expect, it, vi } from "vitest";
import { applySmsVote, parseBudgetVoteText } from "./polls/sms-votes";
import { copy, joinClosedCopy, statusCopy } from "../agents/conductor/copy";
import { closeDuePolls, handleEvent } from "../agents/conductor";
import { assignments, games, players, polls } from "../db";
import type { GameState, OutboundIntent } from "../types";
import { processWebhookPayload, type ProcessWebhookDependencies } from "./processor";
import { MockMemoryDatabaseClient } from "./testing/memory-db";

function dmPayload(text: string, eventId: string, handle = "+15550000001", chatId = "dm-1") {
  return {
    api_version: "v3",
    event_type: "message.received",
    event_id: eventId,
    created_at: new Date().toISOString(),
    data: {
      id: `message-${eventId}`,
      chat: { id: chatId, is_group: false },
      sender_handle: { handle },
      parts: [{ type: "text", value: text }]
    }
  };
}

function groupPayload(text: string, eventId: string, handle = "+15550000001", chatId = "group-1") {
  return {
    api_version: "v3",
    event_type: "message.received",
    event_id: eventId,
    created_at: new Date().toISOString(),
    data: {
      id: `message-${eventId}`,
      chat: { id: chatId, is_group: true },
      sender_handle: { handle },
      parts: [{ type: "text", value: text }]
    }
  };
}

function votePayload(input: { eventId: string; pollMessageId: string; optionId: string; handle: string }) {
  return {
    api_version: "v3",
    event_type: "poll.vote.added",
    event_id: input.eventId,
    created_at: new Date().toISOString(),
    data: {
      message_id: input.pollMessageId,
      option_id: input.optionId,
      sender_handle: { handle: input.handle },
      chat: { id: "group-1", is_group: true }
    }
  };
}

function mockOutbound() {
  return vi.fn(async (_intent: OutboundIntent) => {
    void _intent;
    return { status: "sent" as const, messageId: "mock-out" };
  });
}

function sentTexts(outboundSend: ReturnType<typeof mockOutbound>): string[] {
  return outboundSend.mock.calls.map((call) =>
    (call[0] as OutboundIntent).parts.map((part) => (part.type === "text" ? part.value : "")).join("\n")
  );
}

async function seedPlayer(db: MockMemoryDatabaseClient, gameId: string, handle: string, chatId = "dm-1") {
  return players.create(
    {
      game_id: gameId,
      handle,
      display_name: `Player${handle.slice(-2)}`,
      dm_chat_id: chatId,
      state: "CONSENTED",
      joined_via: "manual"
    },
    db
  );
}

function baseDeps(db: MockMemoryDatabaseClient, overrides: Partial<ProcessWebhookDependencies> = {}): ProcessWebhookDependencies {
  return {
    db,
    outboundSend: mockOutbound(),
    systemTextSend: vi.fn(async () => ({ status: "sent" as const, messageId: "sys-out" })),
    track: vi.fn(),
    demoMode: true,
    ...overrides
  };
}

describe("[MOCK] sms experience: HELP and STATUS", () => {
  it.each(["OPEN", "POLLING", "LOCKED", "DRAWN", "INTERVIEWING", "COLLECTING", "READY", "REVEALED"] as const)(
    "answers HELP in a DM at stage %s with the help copy and never starts the interview",
    async (state) => {
      const db = new MockMemoryDatabaseClient();
      const game = await games.create({ code: "HELP01", name: "MOCK help", state: state as GameState }, db);
      await seedPlayer(db, game.id, "+15550000001");
      const deps = baseDeps(db);
      const interviewer = vi.fn(async () => ({ profile: null, intents: [] }));
      deps.interviewer = interviewer as never;

      await processWebhookPayload(dmPayload("help", `evt-help-${state}`), deps);

      const outboundSend = deps.outboundSend as ReturnType<typeof mockOutbound>;
      expect(sentTexts(outboundSend)).toEqual([copy.help]);
      expect(interviewer).not.toHaveBeenCalled();
    }
  );

  it.each(["OPEN", "POLLING", "INTERVIEWING", "READY", "REVEALED"] as const)(
    "answers STATUS in a DM at stage %s with the stage and the next thing to do",
    async (state) => {
      const db = new MockMemoryDatabaseClient();
      const game = await games.create({ code: "STAT01", name: "MOCK status", state: state as GameState }, db);
      await seedPlayer(db, game.id, "+15550000001");
      const deps = baseDeps(db);
      const interviewer = vi.fn(async () => ({ profile: null, intents: [] }));
      deps.interviewer = interviewer as never;

      await processWebhookPayload(dmPayload("where are we?", `evt-status-${state}`), deps);

      const outboundSend = deps.outboundSend as ReturnType<typeof mockOutbound>;
      expect(sentTexts(outboundSend)).toEqual([statusCopy(state as GameState)]);
      expect(interviewer).not.toHaveBeenCalled();
    }
  );

  it("answers STATUS in the group chat without revealing anything", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "GRP01", name: "MOCK group", state: "POLLING", group_chat_id: "group-1" }, db);
    await seedPlayer(db, game.id, "+15550000001");
    const deps = baseDeps(db);

    await processWebhookPayload(groupPayload("status", "evt-grp-status"), deps);

    const outboundSend = deps.outboundSend as ReturnType<typeof mockOutbound>;
    expect(outboundSend).toHaveBeenCalledTimes(1);
    const intent = outboundSend.mock.calls[0][0] as OutboundIntent;
    expect(intent.chatId).toBe("group-1");
    expect(sentTexts(outboundSend)[0]).toBe(statusCopy("POLLING"));
  });

  it("answers HELP from an unknown number with the join explainer instead of creating a game", async () => {
    const db = new MockMemoryDatabaseClient();
    const deps = baseDeps(db);

    await processWebhookPayload(dmPayload("help", "evt-stranger-help", "+447700900999", "dm-stranger"), deps);

    const systemTextSend = deps.systemTextSend as ReturnType<typeof vi.fn>;
    expect(systemTextSend).toHaveBeenCalledTimes(1);
    expect(systemTextSend.mock.calls[0][0].text).toBe(copy.helpUnknown);
    expect(db.rows("games")).toHaveLength(0);
  });

  it("a casual unknown first text gets the join explainer and silently creates no game", async () => {
    const db = new MockMemoryDatabaseClient();
    const deps = baseDeps(db);

    await processWebhookPayload(dmPayload("hi there, how does this work exactly?", "evt-stranger-hi", "+447700900998", "dm-stranger2"), deps);

    expect(db.rows("games")).toHaveLength(0);
    expect(db.rows("players")).toHaveLength(0);
    const systemTextSend = deps.systemTextSend as ReturnType<typeof vi.fn>;
    expect(systemTextSend).toHaveBeenCalledTimes(1);
    expect(systemTextSend.mock.calls[0][0].text).toBe(copy.helpUnknown);
  });

  it("a bare JOIN from an unknown number still zero-signups a new game", async () => {
    const db = new MockMemoryDatabaseClient();
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    await processWebhookPayload(dmPayload("JOIN", "evt-stranger-join", "+447700900997", "dm-stranger3"), deps);

    expect(db.rows("games")).toHaveLength(1);
    expect(db.rows("players")).toHaveLength(1);
  });

  it("treats unsubscribe as STOP and marks the player LEFT", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "STOP01", name: "MOCK stop", state: "POLLING" }, db);
    const player = await seedPlayer(db, game.id, "+15550000001");
    const deps = baseDeps(db);

    await processWebhookPayload(dmPayload("unsubscribe", "evt-unsub"), deps);

    const updated = await players.getById(player.id, db);
    expect(updated?.state).toBe("LEFT");
    const outboundSend = deps.outboundSend as ReturnType<typeof mockOutbound>;
    expect(sentTexts(outboundSend)).toContain(copy.stopped);
  });

  it("never treats a plausible wish or name as a command during the interview", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "WISH01", name: "MOCK wish", state: "INTERVIEWING" }, db);
    await seedPlayer(db, game.id, "+15550000001");
    const deps = baseDeps(db);
    const interviewer = vi.fn(async () => ({ profile: null, intents: [] }));
    deps.interviewer = interviewer as never;
    deps.conductor = async () => {};

    await processWebhookPayload(dmPayload("Eve", "evt-name-eve"), deps);
    await processWebhookPayload(dmPayload("help me pick something warm", "evt-wish-help"), deps);

    expect(interviewer).toHaveBeenCalledTimes(2);
    const outboundSend = deps.outboundSend as ReturnType<typeof mockOutbound>;
    expect(sentTexts(outboundSend)).not.toContain(copy.help);
  });
});

describe("[MOCK] sms experience: poll timing truth", () => {
  async function seedPolling(db: MockMemoryDatabaseClient, closesAt: string, votes: [number, number, number] = [0, 1, 1]) {
    const game = await games.create(
      { code: "TIMING", name: "MOCK timing", state: "POLLING", group_chat_id: "group-1", budget_poll_message_id: "poll-1" },
      db
    );
    const roster = [];
    for (let index = 0; index < 3; index += 1) {
      roster.push(await seedPlayer(db, game.id, `+1555000000${index}`, `dm-${index}`));
    }
    const poll = await polls.create(
      {
        game_id: game.id,
        purpose: "budget",
        linq_message_id: "poll-1",
        options_json: [
          { option_id: "opt-10", text: "$10", votes: votes[0] },
          { option_id: "opt-20", text: "$20", votes: votes[1] },
          { option_id: "opt-30", text: "$30", votes: votes[2] }
        ],
        closes_at: closesAt
      },
      db
    );
    return { game, roster, poll };
  }

  it("a vote landing after closes_at never counts, and the overdue poll closes on the spot", async () => {
    const db = new MockMemoryDatabaseClient();
    const { poll, roster } = await seedPolling(db, "2020-01-01T00:00:00.000Z", [0, 1, 1]);
    const deps = baseDeps(db);

    await processWebhookPayload(
      votePayload({ eventId: "evt-late-vote", pollMessageId: "poll-1", optionId: "opt-10", handle: roster[0].handle }),
      deps
    );

    const updated = (await polls.getById(poll.id, db))!;
    expect(updated.options_json.find((option) => option.option_id === "opt-10")?.votes).toBe(0);
    expect(updated.result_option_id).toBe("opt-20");
  });

  it("closes an overdue poll when any unrelated text arrives instead of waiting for the cron tick", async () => {
    const db = new MockMemoryDatabaseClient();
    const { poll, roster } = await seedPolling(db, "2020-01-01T00:00:00.000Z");
    const player = roster[0];
    await players.update(player.id, { dm_chat_id: "dm-late" }, db);
    const deps = baseDeps(db);

    await processWebhookPayload(dmPayload("status", "evt-nudge-close", player.handle, "dm-late"), deps);

    const updated = (await polls.getById(poll.id, db))!;
    expect(updated.result_option_id).toBe("opt-20");
  });

  it("a vote inside the window still counts and does not close early when not everyone voted", async () => {
    const db = new MockMemoryDatabaseClient();
    const future = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const { poll, roster } = await seedPolling(db, future, [0, 1, 0]);
    const deps = baseDeps(db);

    await processWebhookPayload(
      votePayload({ eventId: "evt-early-vote", pollMessageId: "poll-1", optionId: "opt-30", handle: roster[2].handle }),
      deps
    );

    const updated = (await polls.getById(poll.id, db))!;
    expect(updated.options_json.find((option) => option.option_id === "opt-30")?.votes).toBe(1);
    expect(updated.result_option_id ?? null).toBeNull();
    const game = await games.getById(poll.game_id, db);
    expect(game?.state).toBe("POLLING");
  });

  it("conductor closes an expired poll on a vote event even when not everyone has voted", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, poll } = await seedPolling(db, "2020-01-01T00:00:00.000Z", [0, 1, 0]);
    const outboundSend = mockOutbound();
    const startInterview = vi.fn(async () => []);

    await handleEvent(
      { type: "poll.vote", game_id: game.id, poll_id: poll.id, option_id: "opt-10", player_id: "anyone", op: "add" },
      { db, outboundSend, startInterview, now: () => new Date("2020-01-02T00:00:00.000Z") }
    );

    const updated = (await polls.getById(poll.id, db))!;
    expect(updated.result_option_id).toBe("opt-20");
  });
});

describe("[MOCK] sms experience: duplicates, leavers, late joiners, odd games", () => {
  it("a duplicated JOIN webhook produces the welcome exactly once", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "DUP01", name: "MOCK dup", state: "OPEN" }, db);
    await seedPlayer(db, game.id, "+15550000002", "dm-organiser");
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    const payload = dmPayload(`JOIN DUP01`, "evt-dup-join", "+15550000077", "dm-dup");
    await processWebhookPayload(payload, deps);
    await processWebhookPayload(payload, deps);

    // The organiser plus the joiner: the duplicated webhook adds nobody twice.
    expect(db.rows("players")).toHaveLength(2);
    const outboundSend = deps.outboundSend as ReturnType<typeof mockOutbound>;
    expect(sentTexts(outboundSend).filter((text) => text === copy.zeroSignupWelcome("DUP01"))).toHaveLength(1);
    expect(sentTexts(outboundSend).filter((text) => text === copy.alreadyJoined("DUP01"))).toHaveLength(0);
  });

  it("a late joiner after LOCKED is told joining is closed and is not added", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "LATE01", name: "MOCK late", state: "LOCKED" }, db);
    void game;
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    await processWebhookPayload(dmPayload("JOIN LATE01", "evt-late-join", "+15550000088", "dm-latejoin"), deps);

    expect(db.rows("players")).toHaveLength(0);
    const systemTextSend = deps.systemTextSend as ReturnType<typeof vi.fn>;
    expect(systemTextSend).toHaveBeenCalledTimes(1);
    expect(String(systemTextSend.mock.calls[0][0].text)).toContain("joining is closed");
  });

  it("a player leaving mid-poll lowers the everyone-voted bar so the draw is not stuck", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "LEAVE1", name: "MOCK leave", state: "POLLING", group_chat_id: "group-1", budget_poll_message_id: "poll-1" },
      db
    );
    const roster = [];
    for (let index = 0; index < 4; index += 1) {
      roster.push(await seedPlayer(db, game.id, `+1555000010${index}`, `dm-leave-${index}`));
    }
    const future = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const poll = await polls.create(
      {
        game_id: game.id,
        purpose: "budget",
        linq_message_id: "poll-1",
        options_json: [
          { option_id: "opt-10", text: "$10", votes: 0 },
          { option_id: "opt-20", text: "$20", votes: 2 },
          { option_id: "opt-30", text: "$30", votes: 1 }
        ],
        closes_at: future
      },
      db
    );

    // Three of four players have voted; the fourth leaves instead of voting.
    await players.update(roster[3].id, { state: "LEFT" }, db);
    const outboundSend = mockOutbound();
    const startInterview = vi.fn(async () => []);

    await handleEvent(
      { type: "poll.vote", game_id: game.id, poll_id: poll.id, option_id: "opt-20", player_id: roster[0].id, op: "add" },
      { db, outboundSend, startInterview }
    );

    const updated = (await polls.getById(poll.id, db))!;
    expect(updated.result_option_id).toBe("opt-20");
    expect((await games.getById(game.id, db))?.state).not.toBe("POLLING");
    expect(db.rows("assignments")).toHaveLength(3);
  });


  it("still closes the game when the too-few-players notice fails to send", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "FEW02", name: "MOCK few fail", state: "LOCKED", group_chat_id: "group-1", budget_minor: 2000 },
      db
    );
    await seedPlayer(db, game.id, "+15550000311", "dm-fewf-1");
    await seedPlayer(db, game.id, "+15550000312", "dm-fewf-2");
    const failingSend = vi.fn(async (_intent: OutboundIntent) => {
      void _intent;
      throw new Error("mock outbox failure");
    });

    await handleEvent({ type: "game.locked", game_id: game.id }, { db, outboundSend: failingSend });

    expect((await games.getById(game.id, db))?.state).toBe("CLOSED");
  });

  it("an odd number of players still draws a complete circle", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "ODD01", name: "MOCK odd", state: "LOCKED", group_chat_id: "group-1", budget_minor: 2000 },
      db
    );
    for (let index = 0; index < 5; index += 1) {
      await seedPlayer(db, game.id, `+1555000020${index}`, `dm-odd-${index}`);
    }
    const outboundSend = mockOutbound();
    const startInterview = vi.fn(async () => []);

    await handleEvent({ type: "game.locked", game_id: game.id }, { db, outboundSend, startInterview });

    const rows = db.rows("assignments") as Array<{ giver_id: string; receiver_id: string }>;
    expect(rows).toHaveLength(5);
    expect(rows.every((row) => row.giver_id !== row.receiver_id)).toBe(true);
    expect(new Set(rows.map((row) => row.giver_id)).size).toBe(5);
    expect(new Set(rows.map((row) => row.receiver_id)).size).toBe(5);
  });

  it("a game left with fewer than three players closes gracefully instead of sticking in LOCKED", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "FEW01", name: "MOCK few", state: "LOCKED", group_chat_id: "group-1", budget_minor: 2000 },
      db
    );
    const keeper = await seedPlayer(db, game.id, "+15550000301", "dm-few-1");
    void keeper;
    await seedPlayer(db, game.id, "+15550000302", "dm-few-2");
    const leaver = await seedPlayer(db, game.id, "+15550000303", "dm-few-3");
    await players.update(leaver.id, { state: "LEFT" }, db);
    const statesAtSend: Array<string | undefined> = [];
    const outboundSend = vi.fn(async (intent: OutboundIntent) => {
      statesAtSend.push((await games.getById(intent.gameId, db))?.state);
      return { status: "sent" as const, messageId: "mock-out" };
    });
    const startInterview = vi.fn(async () => []);

    await handleEvent({ type: "game.locked", game_id: game.id }, { db, outboundSend, startInterview });

    expect((await games.getById(game.id, db))?.state).toBe("CLOSED");
    expect(statesAtSend).toEqual(["LOCKED"]);
    expect(sentTexts(outboundSend)).toContain(copy.tooFewPlayers);
    expect(db.rows("assignments")).toHaveLength(0);
    expect(startInterview).not.toHaveBeenCalled();
  });
});

describe("[MOCK] sms experience: closeDuePolls backstop", () => {
  it("closes a due poll exactly once even if the cron tick fires repeatedly", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "CRON01", name: "MOCK cron", state: "POLLING", group_chat_id: "group-1", budget_poll_message_id: "poll-1" },
      db
    );
    for (let index = 0; index < 3; index += 1) {
      await seedPlayer(db, game.id, `+1555000040${index}`, `dm-cron-${index}`);
    }
    await polls.create(
      {
        game_id: game.id,
        purpose: "budget",
        linq_message_id: "poll-1",
        options_json: [
          { option_id: "opt-10", text: "$10", votes: 0 },
          { option_id: "opt-20", text: "$20", votes: 2 },
          { option_id: "opt-30", text: "$30", votes: 0 }
        ],
        closes_at: "2020-01-01T00:00:00.000Z"
      },
      db
    );
    const outboundSend = mockOutbound();
    const startInterview = vi.fn(async () => []);
    const deps = { db, outboundSend, startInterview, now: () => new Date("2020-01-02T00:00:00.000Z") };

    expect(await closeDuePolls(deps)).toBe(1);
    expect(await closeDuePolls(deps)).toBe(0);
    expect(sentTexts(outboundSend).filter((text) => text === copy.pollClosed)).toHaveLength(1);
  });
});

describe("[MOCK] sms voting fallback", () => {
  const voteOptions = [
    { option_id: "opt-10", text: "$10", votes: 0 },
    { option_id: "opt-20", text: "$20", votes: 0 },
    { option_id: "opt-30", text: "$30", votes: 0 }
  ];

  async function seedVoteGame(db: MockMemoryDatabaseClient, playerCount = 3, closesAt?: string) {
    const game = await games.create(
      { code: "VOTES", name: "MOCK votes", state: "POLLING", group_chat_id: "group-1", budget_poll_message_id: "poll-1" },
      db
    );
    const roster = [];
    for (let index = 0; index < playerCount; index += 1) {
      roster.push(await seedPlayer(db, game.id, `+1555000050${index}`, `dm-vote-${index}`));
    }
    const poll = await polls.create(
      {
        game_id: game.id,
        purpose: "budget",
        linq_message_id: "poll-1",
        options_json: voteOptions.map((option) => ({ ...option })),
        closes_at: closesAt ?? new Date(Date.now() + 10 * 60 * 1000).toISOString()
      },
      db
    );
    return { game, roster, poll };
  }

  function optionById(pollRow: { options_json: import("../types").PollOption[] }, id: string) {
    return pollRow.options_json.find((option) => option.option_id === id)!;
  }

  it("parses exactly one clear budget choice and nothing casual or ambiguous", () => {
    expect(parseBudgetVoteText("20", voteOptions)).toBe("opt-20");
    expect(parseBudgetVoteText("$10", voteOptions)).toBe("opt-10");
    expect(parseBudgetVoteText("ten", voteOptions)).toBe("opt-10");
    expect(parseBudgetVoteText("Thirty!", voteOptions)).toBe("opt-30");
    expect(parseBudgetVoteText("option 2", voteOptions)).toBe("opt-20");
    expect(parseBudgetVoteText("option one", voteOptions)).toBe("opt-10");
    expect(parseBudgetVoteText("maybe 20?", voteOptions)).toBeNull();
    expect(parseBudgetVoteText("$30?", voteOptions)).toBeNull();
    expect(parseBudgetVoteText("20?", voteOptions)).toBeNull();
    expect(parseBudgetVoteText("ten?", voteOptions)).toBeNull();
    expect(parseBudgetVoteText("15", voteOptions)).toBeNull();
    expect(parseBudgetVoteText("hello", voteOptions)).toBeNull();
    expect(parseBudgetVoteText("20 20", voteOptions)).toBeNull();
    expect(parseBudgetVoteText("option 9", voteOptions)).toBeNull();
    expect(parseBudgetVoteText("", voteOptions)).toBeNull();
  });

  it("counts a group text that is exactly one budget choice as that player's vote with a friendly ack", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    await processWebhookPayload(groupPayload("$20", "evt-vote-1", roster[0].handle), deps);

    const updated = (await polls.getById(poll.id, db))!;
    const twenty = optionById(updated, "opt-20");
    expect(twenty.sms_voter_player_ids).toEqual([roster[0].id]);
    expect(twenty.votes).toBe(1);
    const outboundSend = deps.outboundSend as ReturnType<typeof mockOutbound>;
    expect(sentTexts(outboundSend)).toEqual([copy.voteAck("$20")]);
  });

  it("is idempotent across duplicate webhook delivery of the same vote", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    const payload = groupPayload("20", "evt-vote-dup", roster[0].handle);
    await processWebhookPayload(payload, deps);
    await processWebhookPayload(payload, deps);

    const updated = (await polls.getById(poll.id, db))!;
    expect(optionById(updated, "opt-20").sms_voter_player_ids).toEqual([roster[0].id]);
    expect(optionById(updated, "opt-20").votes).toBe(1);
  });

  it("lets a player change their vote before the poll closes, never counting them twice", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    await processWebhookPayload(groupPayload("20", "evt-vote-a", roster[0].handle), deps);
    await processWebhookPayload(groupPayload("thirty", "evt-vote-b", roster[0].handle), deps);

    const updated = (await polls.getById(poll.id, db))!;
    expect(optionById(updated, "opt-20").votes).toBe(0);
    expect(optionById(updated, "opt-20").sms_voter_player_ids ?? []).toEqual([]);
    expect(optionById(updated, "opt-30").sms_voter_player_ids).toEqual([roster[0].id]);
    expect(optionById(updated, "opt-30").votes).toBe(1);
  });

  it("never counts a vote text after closes_at", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db, 3, "2020-01-01T00:00:00.000Z");
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    await processWebhookPayload(groupPayload("20", "evt-vote-late", roster[0].handle), deps);

    const updated = (await polls.getById(poll.id, db))!;
    expect(updated.options_json.every((option) => (option.sms_voter_player_ids ?? []).length === 0)).toBe(true);
    const outboundSend = deps.outboundSend as ReturnType<typeof mockOutbound>;
    expect(sentTexts(outboundSend)).not.toContain(copy.voteAck("$20"));
  });

  it("closes the poll when every active player has voted across iMessage and SMS together", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, roster, poll } = await seedVoteGame(db);
    const deps = baseDeps(db);

    // One iMessage poll tap, two SMS text votes: three active players in total.
    await processWebhookPayload(
      votePayload({ eventId: "evt-im-vote", pollMessageId: "poll-1", optionId: "opt-10", handle: roster[0].handle }),
      deps
    );
    expect((await games.getById(game.id, db))?.state).toBe("POLLING");
    await processWebhookPayload(groupPayload("20", "evt-sms-vote-1", roster[1].handle), deps);
    expect((await games.getById(game.id, db))?.state).toBe("POLLING");
    await processWebhookPayload(groupPayload("twenty", "evt-sms-vote-2", roster[2].handle), deps);

    const updated = (await polls.getById(poll.id, db))!;
    expect(updated.result_option_id).toBe("opt-20");
    expect((await games.getById(game.id, db))?.state).not.toBe("POLLING");
  });

  it("a later exact Linq tally never overwrites SMS votes", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};
    deps.linq = { getPoll: async () => [{ option_id: "opt-10", votes: 2 }] };

    await processWebhookPayload(groupPayload("twenty", "evt-sms-first", roster[1].handle), deps);
    await processWebhookPayload(
      votePayload({ eventId: "evt-im-exact", pollMessageId: "poll-1", optionId: "opt-10", handle: roster[0].handle }),
      deps
    );

    const updated = (await polls.getById(poll.id, db))!;
    expect(optionById(updated, "opt-10").votes).toBe(2);
    const twenty = optionById(updated, "opt-20");
    expect(twenty.remote_votes).toBe(0);
    expect(twenty.sms_voter_player_ids).toEqual([roster[1].id]);
    expect(twenty.votes).toBe(1);
  });

  it("casual group conversation during polling never becomes a vote", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    await processWebhookPayload(groupPayload("I think maybe 20 is best, what do you reckon?", "evt-casual", roster[0].handle), deps);

    const updated = (await polls.getById(poll.id, db))!;
    expect(updated.options_json.every((option) => option.votes === 0)).toBe(true);
    const outboundSend = deps.outboundSend as ReturnType<typeof mockOutbound>;
    expect(sentTexts(outboundSend).some((text) => text.startsWith("Vote noted"))).toBe(false);
  });


  it("a question about the budget is never counted as a vote", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    await processWebhookPayload(groupPayload("$30?", "evt-budget-question", roster[0].handle), deps);

    const updated = (await polls.getById(poll.id, db))!;
    expect(updated.options_json.every((option) => option.votes === 0)).toBe(true);
  });

  it("a player who left the game cannot vote by text", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db);
    await players.update(roster[0].id, { state: "LEFT" }, db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    await processWebhookPayload(groupPayload("20", "evt-leaver-vote", roster[0].handle), deps);

    const updated = (await polls.getById(poll.id, db))!;
    expect(updated.options_json.every((option) => (option.sms_voter_player_ids ?? []).length === 0)).toBe(true);
  });

  it("an iMessage tap supersedes the same player's earlier text vote instead of double-counting", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    await processWebhookPayload(groupPayload("20", "evt-text-first", roster[0].handle), deps);
    await processWebhookPayload(
      votePayload({ eventId: "evt-tap-after", pollMessageId: "poll-1", optionId: "opt-10", handle: roster[0].handle }),
      deps
    );

    const updated = (await polls.getById(poll.id, db))!;
    expect(optionById(updated, "opt-20").votes).toBe(0);
    expect(optionById(updated, "opt-20").sms_voter_player_ids ?? []).toEqual([]);
    expect(optionById(updated, "opt-10").votes).toBe(1);
    const total = updated.options_json.reduce((sum, option) => sum + option.votes, 0);
    expect(total).toBe(1);
  });

  it("leaving the game withdraws that player's text votes", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    await processWebhookPayload(groupPayload("20", "evt-vote-then-leave", roster[0].handle), deps);
    await processWebhookPayload(groupPayload("STOP", "evt-stop-after-vote", roster[0].handle), deps);

    const updated = (await polls.getById(poll.id, db))!;
    expect(optionById(updated, "opt-20").votes).toBe(0);
    expect(optionById(updated, "opt-20").sms_voter_player_ids ?? []).toEqual([]);
  });

  it("copy tells players they can tap the poll or reply 10, 20 or 30", () => {
    expect(copy.pollIntro).toContain("tap the poll, or reply 10, 20 or 30");
    expect(copy.voteAck("$20").length).toBeLessThanOrEqual(160);
    expect(copy.voteAck("$20")).toContain("change it until voting closes");
  });

  it("a text vote supersedes the same player's earlier iMessage tap (latest channel wins)", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    // Tap $10 first, then text "20": the player must count once, on opt-20.
    await processWebhookPayload(
      votePayload({ eventId: "evt-tap-first", pollMessageId: "poll-1", optionId: "opt-10", handle: roster[0].handle }),
      deps
    );
    expect(optionById((await polls.getById(poll.id, db))!, "opt-10").votes).toBe(1);
    await processWebhookPayload(groupPayload("20", "evt-text-second", roster[0].handle), deps);

    const updated = (await polls.getById(poll.id, db))!;
    expect(optionById(updated, "opt-10").votes).toBe(0);
    expect(optionById(updated, "opt-20").votes).toBe(1);
    expect(optionById(updated, "opt-20").sms_voter_player_ids).toEqual([roster[0].id]);
  });

  it("a tap supersedes the same player's earlier text vote and the text position does not resurrect on untap", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    await processWebhookPayload(groupPayload("20", "evt-text-first", roster[0].handle), deps);
    await processWebhookPayload(
      votePayload({ eventId: "evt-tap-second", pollMessageId: "poll-1", optionId: "opt-10", handle: roster[0].handle }),
      deps
    );
    let updated = (await polls.getById(poll.id, db))!;
    expect(optionById(updated, "opt-10").votes).toBe(1);
    expect(optionById(updated, "opt-20").votes).toBe(0);

    // Untapping removes the one vote; the consumed text vote stays consumed.
    const removal = votePayload({ eventId: "evt-untap", pollMessageId: "poll-1", optionId: "opt-10", handle: roster[0].handle });
    removal.event_type = "poll.vote.removed";
    await processWebhookPayload(removal, deps);
    updated = (await polls.getById(poll.id, db))!;
    expect(optionById(updated, "opt-10").votes).toBe(0);
    expect(optionById(updated, "opt-20").votes).toBe(0);
  });

  it("a leaver's earlier iMessage vote stops counting while the poll is open", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    await processWebhookPayload(
      votePayload({ eventId: "evt-leaver-tap", pollMessageId: "poll-1", optionId: "opt-10", handle: roster[0].handle }),
      deps
    );
    expect(optionById((await polls.getById(poll.id, db))!, "opt-10").votes).toBe(1);
    await processWebhookPayload(groupPayload("STOP", "evt-leaver-stop", roster[0].handle), deps);

    const updated = (await polls.getById(poll.id, db))!;
    expect(optionById(updated, "opt-10").votes).toBe(0);
  });

  it("reconciles an exact tally with mixed channels: anonymous remote plus tracked plus SMS", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};
    // Physical truth in Linq: 3 taps on opt-10, but only roster[0]'s webhook is
    // ever delivered — the other two stay anonymous forever.
    deps.linq = { getPoll: async () => [{ option_id: "opt-10", votes: 3 }] };

    await processWebhookPayload(groupPayload("20", "evt-mixed-text", roster[1].handle), deps);
    await processWebhookPayload(
      votePayload({ eventId: "evt-mixed-tap", pollMessageId: "poll-1", optionId: "opt-10", handle: roster[0].handle }),
      deps
    );

    const updated = (await polls.getById(poll.id, db))!;
    // opt-10: anonymous 2 (3 physical - 1 tracked) + 1 tracked linq = 3.
    expect(optionById(updated, "opt-10").votes).toBe(3);
    // opt-20: one SMS vote.
    expect(optionById(updated, "opt-20").votes).toBe(1);
  });

  it("STOP after the deadline does not rewrite the frozen tally", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db, 3, new Date(Date.now() + 60_000).toISOString());
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    await processWebhookPayload(groupPayload("20", "evt-timely-text", roster[0].handle), deps);
    expect(optionById((await polls.getById(poll.id, db))!, "opt-20").votes).toBe(1);

    // Time passes beyond closes_at; the player then leaves.
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.now() + 120_000);
      await processWebhookPayload(groupPayload("STOP", "evt-late-stop", roster[0].handle), deps);
      const updated = (await polls.getById(poll.id, db))!;
      expect(optionById(updated, "opt-20").votes).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("late taps on a finalized poll are ignored entirely", async () => {
    const db = new MockMemoryDatabaseClient();
    const { roster, poll } = await seedVoteGame(db);
    const deps = baseDeps(db);

    // All three players vote by text; the poll finalises on the third.
    for (const [index, player] of roster.entries()) {
      await processWebhookPayload(groupPayload("20", `evt-final-${index}`, player.handle), deps);
    }
    const finalised = (await polls.getById(poll.id, db))!;
    expect(finalised.result_option_id).toBe("opt-20");

    await processWebhookPayload(
      votePayload({ eventId: "evt-late-tap", pollMessageId: "poll-1", optionId: "opt-10", handle: roster[0].handle }),
      deps
    );
    const after = (await polls.getById(poll.id, db))!;
    expect(after.options_json).toEqual(finalised.options_json);
  });

  it("legacy rows without metadata recount correctly through applySmsVote", () => {
    const legacy = [
      { option_id: "opt-10", text: "$10", votes: 2 },
      { option_id: "opt-20", text: "$20", votes: 1 },
      { option_id: "opt-30", text: "$30", votes: 0 }
    ];
    const updated = applySmsVote(legacy, "opt-20", "player-x")!;
    const twenty = updated.find((option) => option.option_id === "opt-20")!;
    // The pre-existing iMessage tally survives: 1 remote + 1 sms = 2 effective.
    expect(twenty.votes).toBe(2);
    expect(twenty.remote_votes).toBe(1);
    expect(twenty.sms_voter_player_ids).toEqual(["player-x"]);
    expect(updated.find((option) => option.option_id === "opt-10")!.votes).toBe(2);
  });
});

describe("[MOCK] graceful leaver: post-draw receiver departure", () => {
  async function seedDrawnGame(db: MockMemoryDatabaseClient) {
    const game = await games.create({ code: "DRAWN1", name: "MOCK drawn", state: "INTERVIEWING", group_chat_id: "group-1" }, db);
    const giver = await seedPlayer(db, game.id, "+15550000011", "dm-giver");
    const receiver = await seedPlayer(db, game.id, "+15550000012", "dm-receiver");
    await assignments.create({ game_id: game.id, giver_id: giver.id, receiver_id: receiver.id, seed: "seed-1" }, db);
    return { game, giver, receiver };
  }

  it("DMs the giver when their assigned receiver leaves after the draw, without naming anyone or texting the group", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, giver, receiver } = await seedDrawnGame(db);
    const deps = baseDeps(db);

    await processWebhookPayload(groupPayload("STOP", "evt-receiver-stop", receiver.handle), deps);

    const outboundSend = deps.outboundSend as ReturnType<typeof mockOutbound>;
    const receiverDm = outboundSend.mock.calls.find(
      (call) => (call[0] as OutboundIntent).chatId === "dm-giver" && sentTexts(mockOutbound()).length >= 0
    );
    const texts = sentTexts(outboundSend);
    expect(texts).toContain(copy.receiverLeft);
    // The DM goes only to the giver's private chat, never the group.
    const receiverLeftCall = outboundSend.mock.calls.find((call) =>
      sentTexts(outboundSend).length >= 0 &&
      (call[0] as OutboundIntent).parts.some((part) => part.type === "text" && part.value === copy.receiverLeft)
    );
    expect((receiverLeftCall?.[0] as OutboundIntent).chatId).toBe(giver.dm_chat_id);
    expect((receiverLeftCall?.[0] as OutboundIntent).chatId).not.toBe(game.group_chat_id);
    expect(copy.receiverLeft).not.toContain(receiver.display_name);
    void receiverDm;
  });

  it("sends nothing when the leaver was never a receiver (pre-draw) and skips a giver who also left", async () => {
    const db = new MockMemoryDatabaseClient();
    const preDraw = await games.create({ code: "PREDRW", name: "MOCK pre-draw", state: "OPEN", group_chat_id: "group-1" }, db);
    const joiner = await seedPlayer(db, preDraw.id, "+15550000021", "dm-joiner");
    const deps = baseDeps(db);

    await processWebhookPayload(groupPayload("STOP", "evt-predraw-stop", joiner.handle), deps);
    const texts = sentTexts(deps.outboundSend as ReturnType<typeof mockOutbound>);
    expect(texts).not.toContain(copy.receiverLeft);

    // Giver also left: no DM to them either.
    const db2 = new MockMemoryDatabaseClient();
    const { receiver, giver } = await seedDrawnGame(db2);
    await players.update(giver.id, { state: "LEFT" }, db2);
    const deps2 = baseDeps(db2);
    await processWebhookPayload(groupPayload("STOP", "evt-both-left", receiver.handle), deps2);
    expect(sentTexts(deps2.outboundSend as ReturnType<typeof mockOutbound>)).not.toContain(copy.receiverLeft);
  });
});

describe("[MOCK] graceful join: POLLING joins need a group and an open deadline", () => {
  it("JOIN during POLLING without a group creates no player and gets a polite closed reply", async () => {
    const db = new MockMemoryDatabaseClient();
    await games.create({ code: "POLLG1", name: "MOCK polling game", state: "POLLING" }, db);
    const deps = baseDeps(db);

    await processWebhookPayload(dmPayload("JOIN POLLG1", "evt-join-polling", "+15550000099"), deps);

    expect(await db.count("players")).toBe(0);
    const systemSend = deps.systemTextSend as ReturnType<typeof vi.fn>;
    const replies = systemSend.mock.calls.map((call) => String((call[0] as { text?: string }).text ?? ""));
    expect(replies).toContain(joinClosedCopy("POLLING"));
  });
});

describe("[MOCK] graceful leaver: poll and rejoin immunity", () => {
  it("a tap after leaving never counts nor resurrects the withdrawn ballot", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "VOTES", name: "MOCK votes", state: "POLLING", group_chat_id: "group-1", budget_poll_message_id: "poll-1" },
      db
    );
    const leaver = await seedPlayer(db, game.id, "+15550000060", "dm-leaver");
    await seedPlayer(db, game.id, "+15550000061", "dm-other1");
    await seedPlayer(db, game.id, "+15550000062", "dm-other2");
    const poll = await polls.create(
      {
        game_id: game.id,
        purpose: "budget",
        linq_message_id: "poll-1",
        options_json: [
          { option_id: "opt-10", text: "$10", votes: 0 },
          { option_id: "opt-20", text: "$20", votes: 0 }
        ],
        closes_at: new Date(Date.now() + 10 * 60 * 1000).toISOString()
      },
      db
    );
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    // Vote by tap, leave, then tap again: the ballot stays withdrawn.
    await processWebhookPayload(
      votePayload({ eventId: "evt-tap-before", pollMessageId: "poll-1", optionId: "opt-10", handle: leaver.handle }),
      deps
    );
    await processWebhookPayload(groupPayload("STOP", "evt-stop-mid", leaver.handle), deps);
    expect((await polls.getById(poll.id, db))!.options_json.find((o) => o.option_id === "opt-10")!.votes).toBe(0);
    await processWebhookPayload(
      votePayload({ eventId: "evt-tap-after", pollMessageId: "poll-1", optionId: "opt-10", handle: leaver.handle }),
      deps
    );
    const updated = (await polls.getById(poll.id, db))!;
    expect(updated.options_json.find((o) => o.option_id === "opt-10")!.votes).toBe(0);
  });

  it("a LEFT player cannot rejoin once the game is POLLING but can rejoin while OPEN", async () => {
    const db = new MockMemoryDatabaseClient();
    const pollingGame = await games.create({ code: "REJ1", name: "MOCK rejoin", state: "POLLING" }, db);
    const leaver = await players.create(
      {
        game_id: pollingGame.id,
        handle: "+15550000070",
        display_name: "Leaver",
        dm_chat_id: "dm-rejoin",
        state: "LEFT",
        joined_via: "manual"
      },
      db
    );
    const deps = baseDeps(db);

    await processWebhookPayload(dmPayload(`JOIN ${pollingGame.code}`, "evt-rejoin-polling", leaver.handle), deps);
    expect((await players.getById(leaver.id, db))!.state).toBe("LEFT");
    const systemSend = deps.systemTextSend as ReturnType<typeof vi.fn>;
    const replies = systemSend.mock.calls.map((call) => String((call[0] as { text?: string }).text ?? ""));
    expect(replies).toContain(joinClosedCopy("POLLING"));

    // While OPEN, rejoining still works.
    const openGame = await games.create({ code: "REJ2", name: "MOCK rejoin open", state: "OPEN" }, db);
    await players.update(leaver.id, { game_id: openGame.id }, db);
    await processWebhookPayload(dmPayload(`JOIN ${openGame.code}`, "evt-rejoin-open", leaver.handle), deps);
    expect((await players.getById(leaver.id, db))!.state).toBe("CONSENTED");
  });
});

describe("[MOCK] leaver physical-ballot reconciliation", () => {
  it("a post-leave tap is tracked physically but stays logically zero under exact-tally reconciliation", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "VOTES", name: "MOCK votes", state: "POLLING", group_chat_id: "group-1", budget_poll_message_id: "poll-1" },
      db
    );
    const leaver = await seedPlayer(db, game.id, "+15550000080", "dm-leaver");
    const active = await seedPlayer(db, game.id, "+15550000081", "dm-active");
    await seedPlayer(db, game.id, "+15550000082", "dm-third");
    const poll = await polls.create(
      {
        game_id: game.id,
        purpose: "budget",
        linq_message_id: "poll-1",
        options_json: [
          { option_id: "opt-10", text: "$10", votes: 0 },
          { option_id: "opt-20", text: "$20", votes: 0 }
        ],
        closes_at: new Date(Date.now() + 10 * 60 * 1000).toISOString()
      },
      db
    );
    const deps = baseDeps(db);
    deps.conductor = async () => {};

    await processWebhookPayload(groupPayload("STOP", "evt-leave-first", leaver.handle), deps);
    // The leaver taps after leaving; the physical ballot exists in Linq.
    await processWebhookPayload(
      votePayload({ eventId: "evt-post-leave-tap", pollMessageId: "poll-1", optionId: "opt-10", handle: leaver.handle }),
      deps
    );
    // An active player then taps, and the exact tally (2 physical on opt-10)
    // is imported with it.
    deps.linq = { getPoll: async () => [{ option_id: "opt-10", votes: 2 }] };
    await processWebhookPayload(
      votePayload({ eventId: "evt-active-tap", pollMessageId: "poll-1", optionId: "opt-10", handle: active.handle }),
      deps
    );

    const updated = (await polls.getById(poll.id, db))!;
    const ten = updated.options_json.find((o) => o.option_id === "opt-10")!;
    // Physical 2 = leaver + active. Effective: anonymous (2 - 2 tracked) = 0
    // + non-excluded tracked (1 active) = 1. The leaver's ballot never counts.
    expect(ten.votes).toBe(1);
    expect(ten.linq_voter_player_ids).toEqual(expect.arrayContaining([leaver.id, active.id]));
  });
});

describe("[MOCK] late joiners via group participant management", () => {
  async function seedPollingGameWithGroup(db: MockMemoryDatabaseClient, closesAt?: string) {
    const game = await games.create(
      { code: "LATE1", name: "MOCK late join", state: "POLLING", group_chat_id: "group-1", budget_poll_message_id: "poll-1" },
      db
    );
    for (let index = 0; index < 3; index += 1) {
      const member = await seedPlayer(db, game.id, `+1555000060${index}`, `dm-late-${index}`);
      if (index === 0) await games.update(game.id, { organiser_player_id: member.id }, db);
    }
    await polls.create(
      {
        game_id: game.id,
        purpose: "budget",
        linq_message_id: "poll-1",
        options_json: [
          { option_id: "opt-10", text: "$10", votes: 0 },
          { option_id: "opt-20", text: "$20", votes: 0 }
        ],
        closes_at: closesAt ?? new Date(Date.now() + 10 * 60 * 1000).toISOString()
      },
      db
    );
    return game;
  }

  function participantDeps(db: MockMemoryDatabaseClient) {
    const addParticipant = vi.fn(async () => {});
    const removeParticipant = vi.fn(async () => {});
    const deps = baseDeps(db);
    deps.linq = { addParticipant, removeParticipant };
    deps.conductor = async () => {};
    return { deps, addParticipant, removeParticipant };
  }

  it("a fourth player can join after POLLING opens and then vote", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await seedPollingGameWithGroup(db);
    const { deps, addParticipant } = participantDeps(db);

    await processWebhookPayload(dmPayload(`JOIN ${game.code}`, "evt-late-join", "+15550000099"), deps);

    expect(addParticipant).toHaveBeenCalledTimes(1);
    expect(addParticipant).toHaveBeenCalledWith("group-1", "+15550000099");
    const roster = await players.listByGame(game.id, db);
    expect(roster).toHaveLength(4);
    const joiner = roster.find((row) => row.handle === "+15550000099")!;
    expect(joiner.state).toBe("CONSENTED");
    // The late joiner is told they can reply 10, 20 or 30 in the group.
    const texts = sentTexts(deps.outboundSend as ReturnType<typeof mockOutbound>);
    expect(texts).toContain(copy.lateJoinNextSteps);

    // And their text vote counts.
    await processWebhookPayload(groupPayload("20", "evt-late-vote", joiner.handle), deps);
    const poll = (await polls.listByGame(game.id, db))[0];
    expect(poll.options_json.find((o) => o.option_id === "opt-20")!.votes).toBe(1);
  });

  it("a failed participant add leaves no active player and gets a polite retry reply", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await seedPollingGameWithGroup(db);
    const { deps, addParticipant } = participantDeps(db);
    addParticipant.mockRejectedValue(new Error("cross-service participant unsupported"));

    await processWebhookPayload(dmPayload(`JOIN ${game.code}`, "evt-add-fail", "+15550000098"), deps);

    const roster = await players.listByGame(game.id, db);
    expect(roster.find((row) => row.handle === "+15550000098")).toBeUndefined();
    const systemSend = deps.systemTextSend as ReturnType<typeof vi.fn>;
    const replies = systemSend.mock.calls.map((call) => String((call[0] as { text?: string }).text ?? ""));
    expect(replies).toContain(copy.joinAddFailed(game.code));
  });

  it("joining stays closed from LOCKED onward even with a group", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await seedPollingGameWithGroup(db);
    await games.update(game.id, { state: "LOCKED" }, db);
    const { deps, addParticipant } = participantDeps(db);

    await processWebhookPayload(dmPayload(`JOIN ${game.code}`, "evt-join-locked", "+15550000097"), deps);

    expect(addParticipant).not.toHaveBeenCalled();
    expect((await players.listByGame(game.id, db)).find((row) => row.handle === "+15550000097")).toBeUndefined();
    const systemSend = deps.systemTextSend as ReturnType<typeof vi.fn>;
    const replies = systemSend.mock.calls.map((call) => String((call[0] as { text?: string }).text ?? ""));
    expect(replies).toContain(joinClosedCopy("LOCKED"));
  });

  it("an expired poll deadline makes joining closed even while state is POLLING", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await seedPollingGameWithGroup(db, "2020-01-01T00:00:00.000Z");
    const { deps, addParticipant } = participantDeps(db);

    await processWebhookPayload(dmPayload(`JOIN ${game.code}`, "evt-join-expired", "+15550000096"), deps);

    expect(addParticipant).not.toHaveBeenCalled();
    expect((await players.listByGame(game.id, db)).find((row) => row.handle === "+15550000096")).toBeUndefined();
    const systemSend = deps.systemTextSend as ReturnType<typeof vi.fn>;
    const replies = systemSend.mock.calls.map((call) => String((call[0] as { text?: string }).text ?? ""));
    expect(replies).toContain(copy.pollExpiredJoin);
    expect(replies).not.toContain(joinClosedCopy("POLLING"));
  });

  it("STOP removes the player from the group exactly once, and duplicate STOP does not repeat it", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await seedPollingGameWithGroup(db);
    const { deps, removeParticipant } = participantDeps(db);
    const roster = await players.listByGame(game.id, db);
    const leaver = roster[0];

    await processWebhookPayload(groupPayload("STOP", "evt-stop-once", leaver.handle), deps);
    expect(removeParticipant).toHaveBeenCalledTimes(1);
    expect(removeParticipant).toHaveBeenCalledWith("group-1", leaver.handle);

    await processWebhookPayload(groupPayload("STOP", "evt-stop-twice", leaver.handle), deps);
    expect(removeParticipant).toHaveBeenCalledTimes(1);
  });

  it("a failed participant removal never fails the leave itself", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await seedPollingGameWithGroup(db);
    const { deps, removeParticipant } = participantDeps(db);
    removeParticipant.mockRejectedValue(new Error("provider down"));
    const roster = await players.listByGame(game.id, db);

    await processWebhookPayload(groupPayload("STOP", "evt-stop-resilient", roster[0].handle), deps);
    expect((await players.getById(roster[0].id, db))!.state).toBe("LEFT");
  });

  it("rejoining after STOP re-adds the player to the group during POLLING", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await seedPollingGameWithGroup(db);
    const { deps, addParticipant, removeParticipant } = participantDeps(db);
    const roster = await players.listByGame(game.id, db);
    const leaver = roster[0];

    await processWebhookPayload(groupPayload("STOP", "evt-stop-rejoin", leaver.handle), deps);
    expect(removeParticipant).toHaveBeenCalledTimes(1);
    await processWebhookPayload(dmPayload(`JOIN ${game.code}`, "evt-rejoin-add", leaver.handle), deps);

    expect(addParticipant).toHaveBeenCalledTimes(1);
    expect(addParticipant).toHaveBeenCalledWith("group-1", leaver.handle);
    expect((await players.getById(leaver.id, db))!.state).toBe("CONSENTED");
    // Rejoiners get the late-joiner guidance, not a bare already-joined note.
    const texts = sentTexts(deps.outboundSend as ReturnType<typeof mockOutbound>);
    expect(texts).toContain(copy.lateJoinNextSteps);
  });

  it("an already-active duplicate JOIN never re-adds the participant", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await seedPollingGameWithGroup(db);
    const { deps, addParticipant } = participantDeps(db);
    const roster = await players.listByGame(game.id, db);

    await processWebhookPayload(dmPayload(`JOIN ${game.code}`, "evt-dup-join", roster[0].handle), deps);
    expect(addParticipant).not.toHaveBeenCalled();
    expect((await players.listByGame(game.id, db))).toHaveLength(3);
  });
});

describe("[MOCK] late join race with the draw", () => {
  it("does not activate a joiner when the game leaves POLLING during the participant add", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "RACE1", name: "MOCK race", state: "POLLING", group_chat_id: "group-1", budget_poll_message_id: "poll-1" },
      db
    );
    for (let index = 0; index < 3; index += 1) {
      await seedPlayer(db, game.id, `+1555000070${index}`, `dm-race-${index}`);
    }
    await polls.create(
      {
        game_id: game.id,
        purpose: "budget",
        linq_message_id: "poll-1",
        options_json: [{ option_id: "opt-10", text: "$10", votes: 0 }],
        closes_at: new Date(Date.now() + 10 * 60 * 1000).toISOString()
      },
      db
    );
    const deps = baseDeps(db);
    deps.conductor = async () => {};
    // The draw completes while the provider add is in flight.
    deps.linq = {
      addParticipant: async () => {
        await games.update(game.id, { state: "LOCKED" }, db);
      },
      removeParticipant: async () => {}
    };

    await processWebhookPayload(dmPayload(`JOIN ${game.code}`, "evt-race-join", "+15550000095"), deps);

    expect((await players.listByGame(game.id, db)).find((row) => row.handle === "+15550000095")).toBeUndefined();
    const systemSend = deps.systemTextSend as ReturnType<typeof vi.fn>;
    const replies = systemSend.mock.calls.map((call) => String((call[0] as { text?: string }).text ?? ""));
    expect(replies).toContain(joinClosedCopy("LOCKED"));
  });
});

describe("[MOCK] late join rollback", () => {
  async function seedRaceGame(db: MockMemoryDatabaseClient) {
    const game = await games.create(
      { code: "RACE1", name: "MOCK race", state: "POLLING", group_chat_id: "group-1", budget_poll_message_id: "poll-1" },
      db
    );
    for (let index = 0; index < 3; index += 1) {
      await seedPlayer(db, game.id, `+1555000070${index}`, `dm-race-${index}`);
    }
    await polls.create(
      {
        game_id: game.id,
        purpose: "budget",
        linq_message_id: "poll-1",
        options_json: [{ option_id: "opt-10", text: "$10", votes: 0 }],
        closes_at: new Date(Date.now() + 10 * 60 * 1000).toISOString()
      },
      db
    );
    return game;
  }

  it("rolls back the participant add when the game locks during the round-trip", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await seedRaceGame(db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};
    const removeParticipant = vi.fn(async () => {});
    deps.linq = {
      addParticipant: async () => {
        await games.update(game.id, { state: "LOCKED" }, db);
      },
      removeParticipant
    };

    await processWebhookPayload(dmPayload(`JOIN ${game.code}`, "evt-race-lock", "+15550000095"), deps);

    expect((await players.listByGame(game.id, db)).find((row) => row.handle === "+15550000095")).toBeUndefined();
    expect(removeParticipant).toHaveBeenCalledTimes(1);
    expect(removeParticipant).toHaveBeenCalledWith("group-1", "+15550000095");
  });

  it("rejects the join when the deadline expires during the round-trip even if the state is still POLLING", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await seedRaceGame(db);
    const deps = baseDeps(db);
    deps.conductor = async () => {};
    const removeParticipant = vi.fn(async () => {});
    deps.linq = {
      addParticipant: async () => {
        // Deadline passes while the add is in flight; close job has not run.
        const poll = (await polls.listByGame(game.id, db))[0];
        await polls.update(poll.id, { closes_at: "2020-01-01T00:00:00.000Z" }, db);
      },
      removeParticipant
    };

    await processWebhookPayload(dmPayload(`JOIN ${game.code}`, "evt-race-expire", "+15550000094"), deps);

    expect((await players.listByGame(game.id, db)).find((row) => row.handle === "+15550000094")).toBeUndefined();
    expect(removeParticipant).toHaveBeenCalledTimes(1);
  });
});
