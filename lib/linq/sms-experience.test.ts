import { describe, expect, it, vi } from "vitest";
import { copy, statusCopy } from "../agents/conductor/copy";
import { closeDuePolls, handleEvent } from "../agents/conductor";
import { games, players, polls } from "../db";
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
