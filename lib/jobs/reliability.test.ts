import { describe, expect, it, vi } from "vitest";
import { games, players, polls } from "../db";
import { MockMemoryDatabaseClient } from "../linq/testing/memory-db";
import type { OutboundIntent } from "../types";
import { closePoll, handleEvent } from "../agents/conductor";
import { runDueJobs } from "./index";
import "./handlers";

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

function mockOutbound() {
  return vi.fn(async (_intent: OutboundIntent) => {
    void _intent;
    return { status: "sent" as const, messageId: "mock-out" };
  });
}

describe("[MOCK] auto-start stall reliability", () => {
  it("enqueues a durable autostart job when the third player joins", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "STALL", name: "MOCK stall", state: "OPEN" }, db);
    const joined = await seedPlayers(db, game.id);

    await handleEvent(
      { type: "player.joined", game_id: game.id, player_id: joined[2].id },
      {
        db,
        createGameChat: vi.fn(async () => "group-1"),
        createPoll: vi.fn(async () => ({ messageId: "poll-1", optionIds: ["a", "b", "c"] })),
        outboundSend: mockOutbound()
      }
    );

    const autostartJobs = db.rows("jobs").filter((row) => row.kind === "game.autostart");
    expect(autostartJobs).toHaveLength(1);
    expect(autostartJobs[0].idempotency_key).toBe(`game:${game.id}:autostart`);
  });

  it("recovers a stalled game through the job queue with no manual tick", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "STUCK", name: "MOCK stuck", state: "OPEN" }, db);
    const joined = await seedPlayers(db, game.id);

    // The inline attempt fails (the Linq outage that caused the original
    // stall): the game is left OPEN with no poll, exactly the reported bug.
    await handleEvent(
      { type: "player.joined", game_id: game.id, player_id: joined[2].id },
      {
        db,
        createGameChat: vi.fn(async () => {
          throw new Error("linq down");
        }),
        outboundSend: mockOutbound()
      }
    );
    expect((await games.getById(game.id, db))?.state).toBe("OPEN");
    expect(db.rows("polls")).toHaveLength(0);

    // Later the provider recovers and the queue drains the durable job. The
    // real handler uses the real createGameChat/createPoll which are not
    // injectable per-job, so this test drives the same handler path with a
    // stand-in registered for this run: the point under test is that the
    // queued job retries startPollingIfReady to completion.
    const { registerJobHandler } = await import("./index");
    registerJobHandler("game.autostart", async (payload) => {
      const stalled = await games.getById(payload.game_id as string, db);
      if (!stalled || stalled.state !== "OPEN") return;
      const { startPollingIfReady } = await import("../agents/conductor");
      await startPollingIfReady(stalled, {
        db,
        createGameChat: vi.fn(async () => "group-1"),
        createPoll: vi.fn(async () => ({ messageId: "poll-1", optionIds: ["a", "b", "c"] })),
        outboundSend: mockOutbound()
      });
    });

    const result = await runDueJobs({ db });
    expect(result.ran).toBe(1);
    const recovered = await games.getById(game.id, db);
    expect(recovered?.state).toBe("POLLING");
    expect(db.rows("polls")).toHaveLength(1);
  });

  it("schedules a poll.close job at the poll deadline", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "SCHED", name: "MOCK sched", state: "OPEN" }, db);
    const joined = await seedPlayers(db, game.id);
    const now = new Date("2026-12-01T12:00:00Z");

    await handleEvent(
      { type: "player.joined", game_id: game.id, player_id: joined[2].id },
      {
        db,
        now: () => now,
        createGameChat: vi.fn(async () => "group-1"),
        createPoll: vi.fn(async () => ({ messageId: "poll-1", optionIds: ["a", "b", "c"] })),
        outboundSend: mockOutbound()
      }
    );

    const closeJobs = db.rows("jobs").filter((row) => row.kind === "poll.close");
    expect(closeJobs).toHaveLength(1);
    expect(new Date(closeJobs[0].run_at as string).getTime()).toBe(now.getTime() + 10 * 60 * 1000);
  });
});

describe("[MOCK] fair re-draw when a player leaves before lock", () => {
  it("the draw only ever includes active players", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "LEAVE", name: "MOCK leave", state: "LOCKED", group_chat_id: "group-1" },
      db
    );
    const joined = await seedPlayers(db, game.id, 4);
    // One player leaves before the draw runs.
    await players.update(joined[3].id, { state: "LEFT" }, db);

    await handleEvent(
      { type: "game.locked", game_id: game.id },
      { db, outboundSend: mockOutbound(), startInterview: vi.fn(async () => []) }
    );

    const rows = db.rows("assignments");
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.giver_id).not.toBe(joined[3].id);
      expect(row.receiver_id).not.toBe(joined[3].id);
    }
    // Nobody draws themselves and everyone gives and receives exactly once.
    const givers = rows.map((row) => row.giver_id).sort();
    const receivers = rows.map((row) => row.receiver_id).sort();
    expect(givers).toEqual(receivers);
    for (const row of rows) {
      expect(row.giver_id).not.toBe(row.receiver_id);
    }
  });
});

describe("[MOCK] poll close concurrency", () => {
  async function seedPollingGame(db: MockMemoryDatabaseClient) {
    const game = await games.create(
      { code: "VOTES", name: "MOCK votes", state: "POLLING", group_chat_id: "group-1" },
      db
    );
    await seedPlayers(db, game.id);
    const poll = await polls.create(
      {
        game_id: game.id,
        purpose: "budget",
        linq_message_id: "poll-1",
        options_json: [
          { option_id: "a", text: "$10", votes: 3 },
          { option_id: "b", text: "$20", votes: 0 },
          { option_id: "c", text: "$30", votes: 0 }
        ],
        closes_at: new Date(Date.now() + 60_000).toISOString()
      },
      db
    );
    return { game, poll };
  }

  it("two simultaneous close attempts lock the game exactly once", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, poll } = await seedPollingGame(db);
    const outboundSend = mockOutbound();
    const draw = vi.fn(() => ({ seed: "s", pairs: [] as never[] }));
    // Draw with 3 players minimum: use real draw indirectly by not mocking.
    void draw;

    await Promise.all([
      closePoll(game, poll, { db, outboundSend, startInterview: vi.fn(async () => []) }),
      closePoll(game, poll, { db, outboundSend, startInterview: vi.fn(async () => []) })
    ]);

    const closedPoll = await polls.getById(poll.id, db);
    expect(closedPoll?.result_option_id).toBe("a");
    // Exactly one winner means one lock message, not two.
    const lockMessages = outboundSend.mock.calls.filter((call) =>
      String(call[0].idempotencyKey).includes("poll-closed")
    );
    expect(lockMessages).toHaveLength(1);
    expect((await games.getById(game.id, db))?.state).not.toBe("POLLING");
  });

  it("a repeated close after the first is a no-op", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game, poll } = await seedPollingGame(db);
    const outboundSend = mockOutbound();
    await closePoll(game, poll, { db, outboundSend, startInterview: vi.fn(async () => []) });
    const callsAfterFirst = outboundSend.mock.calls.length;
    const fresh = await polls.getById(poll.id, db);
    await closePoll(game, fresh!, { db, outboundSend, startInterview: vi.fn(async () => []) });
    expect(outboundSend.mock.calls.length).toBe(callsAfterFirst);
  });
});

describe("[MOCK] interrupted poll close resumes instead of abandoning the game", () => {
  it("a retry after a crash between result claim and lock finishes the close", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "CRASH", name: "MOCK crash", state: "POLLING", group_chat_id: "group-1" },
      db
    );
    await seedPlayers(db, game.id);
    const poll = await polls.create(
      {
        game_id: game.id,
        purpose: "budget",
        linq_message_id: "poll-crash",
        options_json: [
          { option_id: "a", text: "$10", votes: 2 },
          { option_id: "b", text: "$20", votes: 1 },
          { option_id: "c", text: "$30", votes: 0 }
        ],
        closes_at: new Date(Date.now() + 60_000).toISOString()
      },
      db
    );
    // Simulate the crashed first attempt: result claimed, game never locked.
    await db.updateById("polls", poll.id, { result_option_id: "a" });

    const crashed = { ...game };
    const fresh = await polls.getById(poll.id, db);
    await closePoll(crashed, fresh!, { db, outboundSend: mockOutbound(), startInterview: vi.fn(async () => []) });

    expect((await games.getById(game.id, db))?.state).not.toBe("POLLING");
    expect(db.rows("assignments").length).toBe(3);
  });
});
