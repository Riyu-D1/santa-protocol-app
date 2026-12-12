import { describe, expect, it } from "vitest";
import { canTransitionGame, transitionGame, TRANSITIONS } from "./state-machine";
import { games } from "../db";
import { MockMemoryDatabaseClient } from "../linq/testing/memory-db";

async function createGameInState(db: MockMemoryDatabaseClient, state: string) {
  const game = await games.createUnique({ name: "Test" } as never, db);
  if (state !== "DRAFT") {
    await db.updateById("games", game.id, { state });
  }
  return games.getById(game.id, db);
}

describe("canTransitionGame", () => {
  it("allows the happy path forward", () => {
    expect(canTransitionGame("DRAFT", "OPEN")).toBe(true);
    expect(canTransitionGame("OPEN", "POLLING")).toBe(true);
    expect(canTransitionGame("POLLING", "LOCKED")).toBe(true);
    expect(canTransitionGame("LOCKED", "DRAWN")).toBe(true);
    expect(canTransitionGame("REVEALED", "CLOSED")).toBe(true);
  });

  it("never allows backwards moves", () => {
    expect(canTransitionGame("POLLING", "OPEN")).toBe(false);
    expect(canTransitionGame("CLOSED", "OPEN")).toBe(false);
    expect(canTransitionGame("READY", "READY")).toBe(false);
  });

  it("allows cancel and expire only before lock", () => {
    expect(canTransitionGame("OPEN", "CANCELLED")).toBe(true);
    expect(canTransitionGame("POLLING", "EXPIRED")).toBe(true);
    expect(canTransitionGame("LOCKED", "CANCELLED")).toBe(false);
    expect(canTransitionGame("DRAWN", "EXPIRED")).toBe(false);
  });

  it("treats terminal states as absorbing", () => {
    for (const terminal of ["CLOSED", "CANCELLED", "EXPIRED"] as const) {
      expect(TRANSITIONS[terminal]).toHaveLength(0);
    }
  });
});

describe("transitionGame", () => {
  it("advances and writes one audit row per transition", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await createGameInState(db, "OPEN");
    const result = await transitionGame(game!.id, "POLLING", { db, reason: "test" });
    expect(result.outcome).toBe("advanced");
    const updated = await games.getById(game!.id, db);
    expect(updated?.state).toBe("POLLING");
    const audits = db.rows("agent_events").filter((row) => row.kind === "state_transition");
    expect(audits).toHaveLength(1);
    expect(audits[0].summary).toContain("OPEN -> POLLING");
  });

  it("is idempotent when the game is already in the target state", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await createGameInState(db, "POLLING");
    const result = await transitionGame(game!.id, "POLLING", { db });
    expect(result.outcome).toBe("already");
    expect(db.rows("agent_events")).toHaveLength(0);
  });

  it("rejects illegal transitions without writing anything", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await createGameInState(db, "LOCKED");
    const result = await transitionGame(game!.id, "CANCELLED", { db });
    expect(result.outcome).toBe("illegal");
    expect((await games.getById(game!.id, db))?.state).toBe("LOCKED");
    expect(db.rows("agent_events")).toHaveLength(0);
  });

  it("reports conflict and writes no audit when the row moved underneath us", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await createGameInState(db, "OPEN");
    // Simulate a concurrent runner winning the race between read and write:
    // patch updateWhere so the pre-state no longer matches.
    const original = db.updateWhere!.bind(db);
    db.updateWhere = async (table, patch, filters) => {
      if (table === "games") {
        await db.updateById("games", game!.id, { state: "POLLING" });
      }
      return original(table, patch, filters);
    };
    const result = await transitionGame(game!.id, "POLLING", { db });
    expect(result.outcome).toBe("conflict");
    expect(db.rows("agent_events")).toHaveLength(0);
  });

  it("applies extra patches atomically with the state change", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await createGameInState(db, "OPEN");
    await transitionGame(game!.id, "POLLING", { db, patch: { budget_poll_message_id: "msg-1" } });
    const updated = await games.getById(game!.id, db);
    expect(updated?.state).toBe("POLLING");
    expect(updated?.budget_poll_message_id).toBe("msg-1");
  });
});
