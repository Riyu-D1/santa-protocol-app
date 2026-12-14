import { describe, expect, it, vi } from "vitest";
import { assignments, games, outbox, players } from "../../db";
import { LinqApiError } from "../client";
import { MockMemoryDatabaseClient } from "../testing/memory-db";
import { flushOutbox, send } from "./index";
import { copy } from "../../agents/conductor/copy";

const allowGuardian = () => ({ verdict: "allow" as const, ruleId: "none", reason: "test allow" });

async function seedDmChat(db: MockMemoryDatabaseClient) {
  const game = await games.create({ code: "OUTB", name: "MOCK outbound", state: "OPEN" }, db);
  const player = await players.create(
    {
      game_id: game.id,
      handle: "+15550000001",
      display_name: "Mock Player",
      dm_chat_id: "dm-chat",
      state: "CONSENTED",
      joined_via: "manual"
    },
    db
  );
  return { game, player };
}

describe("[MOCK] outbound.send", () => {
  it("passes Guardian, queues idempotently, sends due messages and logs them", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game } = await seedDmChat(db);
    const now = new Date("2026-12-12T12:00:00.000Z");
    const sendMessage = vi.fn().mockResolvedValue({ messageId: "linq-message-1" });

    const result = await send(
      {
        gameId: game.id,
        chatId: "dm-chat",
        parts: [{ type: "text", value: "Right, you're in." }],
        idempotencyKey: "mock-key-1",
        agent: "conductor"
      },
      { db, guardian: allowGuardian, linq: { sendMessage }, now: () => now }
    );

    expect(result).toEqual({ status: "sent", messageId: "linq-message-1" });
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0][1]).toMatchObject({ idempotency_key: "mock-key-1" });
    expect(db.rows("messages")).toHaveLength(1);
    expect(db.rows("outbox")[0]).toMatchObject({ status: "sent", idempotency_key: "mock-key-1" });

    const repeat = await send(
      {
        gameId: game.id,
        chatId: "dm-chat",
        parts: [{ type: "text", value: "Right, you're in." }],
        idempotencyKey: "mock-key-1",
        agent: "conductor"
      },
      { db, guardian: allowGuardian, linq: { sendMessage }, now: () => now }
    );
    expect(repeat.status).toBe("sent");
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it("orders queued sends behind an existing queued row", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game } = await seedDmChat(db);
    const now = new Date("2026-12-12T12:00:00.000Z");
    const sendMessage = vi.fn().mockResolvedValue({ messageId: "linq-message" });
    const deps = { db, guardian: allowGuardian, linq: { sendMessage }, now: () => now, flush: false };

    await send(
      {
        gameId: game.id,
        chatId: "dm-chat",
        parts: [{ type: "text", value: "first" }],
        idempotencyKey: "mock-key-first",
        agent: "conductor"
      },
      deps
    );
    const second = await send(
      {
        gameId: game.id,
        chatId: "dm-chat",
        parts: [{ type: "text", value: "second" }],
        idempotencyKey: "mock-key-second",
        agent: "conductor"
      },
      deps
    );

    expect(second.status).toBe("queued");
    expect(db.rows("outbox")[1].not_before).toBe("2026-12-12T12:00:00.001Z");
  });


  it("sends bursts immediately while the rolling minute is under thirty sends", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game } = await seedDmChat(db);
    let current = new Date("2026-12-12T12:00:00.000Z").getTime();
    const sendMessage = vi.fn().mockResolvedValue({ messageId: "linq-message" });
    const sleep = vi.fn(async (milliseconds: number) => {
      current += milliseconds;
    });
    const deps = {
      db,
      guardian: allowGuardian,
      linq: { sendMessage },
      now: () => new Date(current),
      sleep
    };

    await send(
      {
        gameId: game.id,
        chatId: "dm-chat",
        parts: [{ type: "text", value: "first" }],
        idempotencyKey: "mock-key-first-flush",
        agent: "conductor"
      },
      deps
    );
    const second = await send(
      {
        gameId: game.id,
        chatId: "dm-chat",
        parts: [{ type: "text", value: "second" }],
        idempotencyKey: "mock-key-second-flush",
        agent: "conductor"
      },
      deps
    );

    expect(sleep).not.toHaveBeenCalled();
    expect(second.status).toBe("sent");
    expect(sendMessage).toHaveBeenCalledTimes(2);
  });

  it("queues the next send until the rolling thirty-per-minute window opens", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game } = await seedDmChat(db);
    const now = new Date("2026-12-12T12:00:00.000Z");
    for (let index = 0; index < 30; index += 1) {
      await db.insert("messages", {
        id: `11111111-1111-4111-8111-1111111111${String(index).padStart(2, "0")}`,
        game_id: game.id,
        chat_id: "dm-chat",
        direction: "out",
        kind: "text",
        body_redacted: "sent",
        agent: "conductor",
        guardian_verdict: "allowed",
        created_at: new Date(now.getTime() - 30_000 + index).toISOString(),
        updated_at: new Date(now.getTime() - 30_000 + index).toISOString()
      });
    }

    const result = await send(
      {
        gameId: game.id,
        chatId: "dm-chat",
        parts: [{ type: "text", value: "thirty first" }],
        idempotencyKey: "mock-key-window",
        agent: "conductor"
      },
      { db, guardian: allowGuardian, linq: { sendMessage: vi.fn() }, now: () => now, flush: false }
    );

    expect(result.status).toBe("queued");
    expect(db.rows("outbox").at(-1)?.not_before).toBe(new Date(now.getTime() - 30_000 + 60_000).toISOString());
  });

  it("backs off a 429 using Retry-After and keeps the row queued", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game } = await seedDmChat(db);
    const now = new Date("2026-12-12T12:00:00.000Z");
    await outbox.enqueue(
      {
        game_id: game.id,
        chat_id: "dm-chat",
        payload_json: { parts: [{ type: "text", value: "queued" }], agent: "conductor" },
        idempotency_key: "mock-rate-limited",
        not_before: now.toISOString()
      },
      db
    );
    await outbox.enqueue(
      {
        game_id: game.id,
        chat_id: "dm-chat",
        payload_json: { parts: [{ type: "text", value: "queued second" }], agent: "conductor" },
        idempotency_key: "mock-rate-limited-second",
        not_before: now.toISOString()
      },
      db
    );
    const sendMessage = vi.fn().mockRejectedValue(new LinqApiError("rate limited", 429, 1007, 5000));

    const result = await flushOutbox({ db, linq: { sendMessage }, now: () => now });

    expect(result).toMatchObject({ sent: 0, failed: 0, rateLimited: true });
    expect(db.rows("outbox")[0]).toMatchObject({
      status: "queued",
      attempts: 1,
      not_before: "2026-12-12T12:00:05.000Z"
    });
    expect(db.rows("outbox")[1]).toMatchObject({
      status: "queued",
      attempts: 0,
      not_before: "2026-12-12T12:00:05.001Z"
    });
  });

  it("supports agentpay experience cards without adding text parts", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game } = await seedDmChat(db);
    const sendMessage = vi.fn().mockResolvedValue({ messageId: "card-message" });

    await send(
      {
        gameId: game.id,
        chatId: "dm-chat",
        parts: [],
        experience: { name: "agentpay", action: "request_payment", params: { checkout_url: "https://zero.linqapp.com/pay/mock" } },
        idempotencyKey: "mock-card-key",
        agent: "treasurer"
      },
      { db, guardian: allowGuardian, linq: { sendMessage }, now: () => new Date() }
    );

    expect(sendMessage.mock.calls[0][1]).toMatchObject({
      experience: { name: "agentpay", action: "request_payment" },
      idempotency_key: "mock-card-key"
    });
    expect(sendMessage.mock.calls[0][1].parts).toBeUndefined();
  });

  it("allows ordinary onboarding copy through the real deterministic Guardian", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game } = await seedDmChat(db);
    const sendMessage = vi.fn().mockResolvedValue({ messageId: "guardian-live-message" });

    const result = await send(
      {
        gameId: game.id,
        chatId: "dm-chat",
        parts: [{ type: "text", value: "Right, you're in. I'll use this DM for secret bits; text STOP any time to leave." }],
        idempotencyKey: "mock-guardian-live",
        agent: "conductor"
      },
      { db, linq: { sendMessage }, now: () => new Date() }
    );

    expect(result.status).toBe("sent");
    expect(db.rows("guardian_events")[0]).toMatchObject({ verdict: "allowed" });
  });


  it("rejects invalid mixed link and experience shapes before Guardian or Linq", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game } = await seedDmChat(db);
    const sendMessage = vi.fn();

    await expect(
      send(
        {
          gameId: game.id,
          chatId: "dm-chat",
          parts: [
            { type: "text", value: "pay here" },
            { type: "link", value: "https://example.com" }
          ],
          idempotencyKey: "mock-invalid-link",
          agent: "treasurer"
        },
        { db, guardian: allowGuardian, linq: { sendMessage } }
      )
    ).rejects.toThrow("must be the only part");

    await expect(
      send(
        {
          gameId: game.id,
          chatId: "dm-chat",
          parts: [{ type: "text", value: "pay here" }],
          experience: { name: "agentpay", action: "request_payment", params: { checkout_url: "https://zero.linqapp.com/pay/mock" } },
          idempotencyKey: "mock-invalid-experience",
          agent: "treasurer"
        },
        { db, guardian: allowGuardian, linq: { sendMessage } }
      )
    ).rejects.toThrow("cannot also carry message parts");
    expect(sendMessage).not.toHaveBeenCalled();
    expect(db.rows("outbox")).toHaveLength(0);
  });


  it("allows Santa reveal DM and group confetti copy through the real Guardian", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "GREV", name: "MOCK guardian reveal", state: "READY", group_chat_id: "group-chat" },
      db
    );
    const revealPlayers = [];
    for (let index = 0; index < 3; index += 1) {
      revealPlayers.push(
        await players.create(
          {
            game_id: game.id,
            handle: `+1555000001${index}`,
            display_name: ["Alice", "Bob", "Carol"][index],
            dm_chat_id: `dm-${index}`,
            state: "PAID",
            joined_via: "manual"
          },
          db
        )
      );
    }
    for (let index = 0; index < 3; index += 1) {
      await assignments.create(
        {
          game_id: game.id,
          giver_id: revealPlayers[index].id,
          receiver_id: revealPlayers[(index + 1) % 3].id,
          seed: "mock-seed"
        },
        db
      );
    }
    const sendMessage = vi.fn().mockResolvedValue({ messageId: "reveal-message" });
    const deps = { db, linq: { sendMessage }, now: () => new Date() };

    const dm = await send(
      {
        gameId: game.id,
        chatId: "dm-0",
        parts: [{ type: "text", value: copy.santaRevealDm(revealPlayers[1].display_name) }],
        idempotencyKey: "mock-guardian-reveal-dm",
        agent: "santa"
      },
      deps
    );
    const group = await send(
      {
        gameId: game.id,
        chatId: "group-chat",
        parts: [{ type: "text", value: copy.santaGroupReveal }],
        effect: { name: "confetti", type: "screen" },
        idempotencyKey: "mock-guardian-reveal-group",
        agent: "santa"
      },
      deps
    );

    expect(dm.status).toBe("sent");
    expect(group.status).toBe("sent");
    expect(db.rows("guardian_events").slice(-2).every((row) => row.verdict === "allowed")).toBe(true);
  });



  it("allows post-draw messages when a player left before the draw (leaver regression)", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      { code: "GLV", name: "MOCK guardian leaver", state: "INTERVIEWING", group_chat_id: "group-chat" },
      db
    );
    const active = [];
    for (let index = 0; index < 3; index += 1) {
      active.push(
        await players.create(
          {
            game_id: game.id,
            handle: `+1555000021${index}`,
            display_name: ["Ana", "Ben", "Cora"][index],
            dm_chat_id: `dm-active-${index}`,
            state: "CONSENTED",
            joined_via: "manual"
          },
          db
        )
      );
    }
    const leaver = await players.create(
      {
        game_id: game.id,
        handle: "+15550000219",
        display_name: "Dan",
        dm_chat_id: "dm-leaver",
        state: "LEFT",
        joined_via: "manual"
      },
      db
    );
    void leaver;
    for (let index = 0; index < 3; index += 1) {
      await assignments.create(
        {
          game_id: game.id,
          giver_id: active[index].id,
          receiver_id: active[(index + 1) % 3].id,
          seed: "mock-seed"
        },
        db
      );
    }
    const sendMessage = vi.fn().mockResolvedValue({ messageId: "leaver-message" });
    const deps = { db, linq: { sendMessage }, now: () => new Date() };

    const group = await send(
      {
        gameId: game.id,
        chatId: "group-chat",
        parts: [{ type: "text", value: copy.interviewsStarted }],
        idempotencyKey: "mock-guardian-leaver-group",
        agent: "conductor"
      },
      deps
    );
    expect(group.status).toBe("sent");
    expect(db.rows("guardian_events").at(-1)).toMatchObject({ verdict: "allowed" });
  });

  it("still delivers the STOP confirmation DM to a player who just left", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "GSTP", name: "MOCK guardian stop", state: "POLLING" }, db);
    const leaver = await players.create(
      {
        game_id: game.id,
        handle: "+15550000319",
        display_name: "Erin",
        dm_chat_id: "dm-erin",
        state: "LEFT",
        joined_via: "manual"
      },
      db
    );
    void leaver;
    await players.create(
      {
        game_id: game.id,
        handle: "+15550000318",
        display_name: "Fred",
        dm_chat_id: "dm-fred",
        state: "CONSENTED",
        joined_via: "manual"
      },
      db
    );
    const sendMessage = vi.fn().mockResolvedValue({ messageId: "stop-message" });

    const result = await send(
      {
        gameId: game.id,
        chatId: "dm-erin",
        parts: [{ type: "text", value: copy.stopped }],
        idempotencyKey: "mock-guardian-stop-dm",
        agent: "conductor"
      },
      { db, linq: { sendMessage }, now: () => new Date() }
    );

    expect(result.status).toBe("sent");
    expect(db.rows("guardian_events").at(-1)).toMatchObject({ verdict: "allowed" });
  });

  it("fails closed when the Guardian throws", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game } = await seedDmChat(db);
    const sendMessage = vi.fn();

    const result = await send(
      {
        gameId: game.id,
        chatId: "dm-chat",
        parts: [{ type: "text", value: "test" }],
        idempotencyKey: "mock-guardian-fail-closed",
        agent: "conductor"
      },
      {
        db,
        guardian: () => {
          throw new Error("mock guardian failure");
        },
        linq: { sendMessage }
      }
    );

    expect(result.status).toBe("blocked");
    expect(sendMessage).not.toHaveBeenCalled();
    expect(db.rows("outbox")).toHaveLength(0);
    expect(db.rows("guardian_events")[0]).toMatchObject({ verdict: "blocked", rule_id: "G7" });
  });

  it("fails closed when the DM recipient cannot be resolved", async () => {
    const db = new MockMemoryDatabaseClient();
    const { game } = await seedDmChat(db);
    const sendMessage = vi.fn();

    const result = await send(
      {
        gameId: game.id,
        chatId: "unknown-dm-chat",
        parts: [{ type: "text", value: "test" }],
        idempotencyKey: "mock-unknown-recipient",
        agent: "conductor"
      },
      { db, linq: { sendMessage } }
    );

    expect(result.status).toBe("blocked");
    expect(sendMessage).not.toHaveBeenCalled();
    expect(db.rows("outbox")).toHaveLength(0);
    expect(db.rows("guardian_events")[0]).toMatchObject({ verdict: "blocked", rule_id: "G7" });
  });

});
