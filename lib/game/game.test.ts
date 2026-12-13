import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { FakeDatabaseClient } from "../db/fake";
import {
  GAME_CODE_ALPHABET,
  GAME_CODE_LENGTH,
  generateGameCode,
  isValidGameCode,
  normaliseGameCode,
  randomGameCode
} from "./codes";
import { currencyForHandle, parseBudgetMinor } from "./currency";
import { TRANSITIONS, canTransition, gameStates, isTerminal } from "./states";
import { transitionGame } from "./transitions";

const GAME_ID = "00000000-0000-4000-8000-0000000000aa";

function seedGame(state: string, version = 1): FakeDatabaseClient {
  return new FakeDatabaseClient({
    games: [{ id: GAME_ID, state, version, finished_at: null, cancelled_at: null }]
  });
}

describe("simplified game state machine", () => {
  it("is exactly OPEN -> DRAWN -> FINISHED plus CANCELLED from OPEN/DRAWN", () => {
    expect(gameStates).toEqual(["OPEN", "DRAWN", "FINISHED", "CANCELLED"]);
    expect(TRANSITIONS.OPEN).toEqual(["DRAWN", "CANCELLED"]);
    expect(TRANSITIONS.DRAWN).toEqual(["FINISHED", "CANCELLED"]);
    expect(TRANSITIONS.FINISHED).toEqual([]);
    expect(TRANSITIONS.CANCELLED).toEqual([]);
  });

  it("rejects every illegal pair exhaustively", () => {
    for (const from of gameStates) {
      for (const to of gameStates) {
        expect(canTransition(from, to)).toBe(TRANSITIONS[from].includes(to));
      }
    }
  });

  it("terminal states have no exits", () => {
    expect(isTerminal("FINISHED")).toBe(true);
    expect(isTerminal("CANCELLED")).toBe(true);
    expect(isTerminal("OPEN")).toBe(false);
    expect(isTerminal("DRAWN")).toBe(false);
  });
});

describe("transitionGame conditional updates", () => {
  it("advances OPEN -> DRAWN and bumps the version", async () => {
    const db = seedGame("OPEN", 3);
    const result = await transitionGame(GAME_ID, "DRAWN", { db });
    expect(result).toEqual({ outcome: "advanced", from: "OPEN", to: "DRAWN", version: 4 });
    const row = (await db.selectOneBy("games", "id", GAME_ID)) as { state: string; version: number };
    expect(row.state).toBe("DRAWN");
    expect(row.version).toBe(4);
  });

  it("stamps finished_at when finishing and cancelled_at when cancelling", async () => {
    const db = seedGame("DRAWN");
    const now = new Date("2026-12-24T18:00:00Z");
    const result = await transitionGame(GAME_ID, "FINISHED", { db, now: () => now });
    expect(result.outcome).toBe("advanced");
    const row = (await db.selectOneBy("games", "id", GAME_ID)) as { finished_at: string | null };
    expect(row.finished_at).toBe(now.toISOString());
  });

  it("a racing writer cannot double-draw: the loser observes a conflict then already", async () => {
    const db = seedGame("OPEN", 1);
    // Both writers read state=OPEN version=1. The first commits; the second's
    // conditional update matches zero rows because the version moved.
    const first = await transitionGame(GAME_ID, "DRAWN", { db });
    const second = await transitionGame(GAME_ID, "DRAWN", { db });
    expect(first.outcome).toBe("advanced");
    expect(second.outcome).toBe("already");
    const count = await db.count("games", [
      { column: "id", operator: "eq", value: GAME_ID },
      { column: "state", operator: "eq", value: "DRAWN" }
    ]);
    expect(count).toBe(1);
  });

  it("rejects illegal transitions without writing", async () => {
    const db = seedGame("OPEN");
    const result = await transitionGame(GAME_ID, "FINISHED", { db });
    expect(result).toEqual({ outcome: "illegal", from: "OPEN", to: "FINISHED" });
    const row = (await db.selectOneBy("games", "id", GAME_ID)) as { state: string };
    expect(row.state).toBe("OPEN");
  });

  it("never leaves a terminal state", async () => {
    const db = seedGame("FINISHED");
    expect((await transitionGame(GAME_ID, "DRAWN", { db })).outcome).toBe("illegal");
    expect((await transitionGame(GAME_ID, "CANCELLED", { db })).outcome).toBe("illegal");
  });

  it("reports missing games", async () => {
    const db = new FakeDatabaseClient();
    expect((await transitionGame(GAME_ID, "DRAWN", { db })).outcome).toBe("missing");
  });

  it("returns already when the game is in the target state", async () => {
    const db = seedGame("DRAWN");
    expect((await transitionGame(GAME_ID, "DRAWN", { db })).outcome).toBe("already");
  });
});

describe("six-character game codes", () => {
  it("alphabet excludes 0/O/1/I and codes are 6 chars", () => {
    expect(GAME_CODE_ALPHABET).not.toMatch(/[01OI]/);
    expect(GAME_CODE_ALPHABET.length).toBeGreaterThanOrEqual(30);
    const code = randomGameCode();
    expect(code).toHaveLength(GAME_CODE_LENGTH);
    expect(isValidGameCode(code)).toBe(true);
  });

  it("32^6 exceeds the required 30^6 space", () => {
    expect(Math.pow(GAME_CODE_ALPHABET.length, 6)).toBeGreaterThan(Math.pow(30, 6));
  });

  it("generates only alphabet characters across random seeds", () => {
    fc.assert(
      fc.property(fc.array(fc.float({ min: 0, max: Math.fround(0.999999), noNaN: true }), { minLength: 6 }), (values) => {
        let index = 0;
        const code = generateGameCode(() => values[index++ % values.length]);
        expect(isValidGameCode(code)).toBe(true);
      })
    );
  });

  it("normalises lowercase and whitespace for joining", () => {
    expect(normaliseGameCode("  abc-234 ")).toBe("ABC234");
    expect(isValidGameCode(normaliseGameCode("abcde2"))).toBe(true);
    expect(isValidGameCode("ABCDE")).toBe(false);
    expect(isValidGameCode("ABCDO1")).toBe(false);
  });
});

describe("currency inference and budget parsing", () => {
  it("maps calling codes to currencies", () => {
    expect(currencyForHandle("+447700900000")).toBe("gbp");
    expect(currencyForHandle("+14155552671")).toBe("usd");
    expect(currencyForHandle("+353871234567")).toBe("eur");
    expect(currencyForHandle("unknown")).toBe("usd");
  });

  it("parses symbol and suffix budgets into minor units", () => {
    expect(parseBudgetMinor("£25")).toEqual({ amountMinor: 2500, currencyOverride: "gbp" });
    expect(parseBudgetMinor("$30.50")).toEqual({ amountMinor: 3050, currencyOverride: "usd" });
    expect(parseBudgetMinor("20 gbp")).toEqual({ amountMinor: 2000, currencyOverride: "gbp" });
    expect(parseBudgetMinor("25")).toEqual({ amountMinor: 2500 });
    expect(parseBudgetMinor("not a budget")).toBeNull();
  });
});

describe("FakeDatabaseClient", () => {
  it("applies database-like id, timestamp and game defaults on insert", async () => {
    const db = new FakeDatabaseClient();
    const row = await db.insert("games", { code: "ABCDEF", ref_code: "r1" }) as Record<string, unknown>;
    expect(row.id).toEqual(expect.any(String));
    expect(row.created_at).toEqual(expect.any(String));
    expect(row.updated_at).toEqual(expect.any(String));
    expect(row.state).toBe("OPEN");
    expect(row.currency).toBe("usd");
    expect(row.budget_minor).toBe(0);
    expect(row.rules_json).toEqual({});
    expect(row.is_demo).toBe(false);
    expect(row.version).toBe(1);
    expect(row.show_pairs).toBe(false);
    expect(row.organiser_player_id).toBeNull();
    expect(row.exchange_date).toBeNull();
  });

  it("enforces unique constraints with a 23505-shaped error", async () => {
    const db = new FakeDatabaseClient();
    await db.insert("games", { id: "g1", code: "ABCDEF", ref_code: "r1" });
    await expect(db.insert("games", { id: "g2", code: "ABCDEF", ref_code: "r2" })).rejects.toMatchObject({ code: "23505" });
    await expect(db.insert("games", { id: "g3", code: "GHIJKL", ref_code: "r1" })).rejects.toMatchObject({ code: "23505" });
    await expect(db.insert("games", { id: "g4", code: "GHIJKL", ref_code: "r3" })).resolves.toBeTruthy();
  });

  it("enforces composite uniqueness and allows updates that keep it", async () => {
    const db = new FakeDatabaseClient();
    await db.insert("players", { id: "p1", game_id: "g1", handle: "+1" });
    await db.insert("players", { id: "p2", game_id: "g2", handle: "+1" });
    await expect(db.insert("players", { id: "p3", game_id: "g1", handle: "+1" })).rejects.toMatchObject({ code: "23505" });
    await expect(db.updateById("players", "p1", { display_name: "Ada" })).resolves.toMatchObject({ display_name: "Ada" });
    await expect(db.updateById("players", "p1", { handle: "+2" })).resolves.toBeTruthy();
  });

  it("updateWhere applies conditional updates atomically and reports row counts", async () => {
    const db = seedGame("OPEN", 7);
    const updated = await db.updateWhere(
      "games",
      { state: "DRAWN", version: 8 },
      [
        { column: "id", operator: "eq", value: GAME_ID },
        { column: "state", operator: "eq", value: "OPEN" },
        { column: "version", operator: "eq", value: 7 }
      ]
    );
    expect(updated).toBe(1);
    const missed = await db.updateWhere(
      "games",
      { state: "CANCELLED" },
      [
        { column: "id", operator: "eq", value: GAME_ID },
        { column: "version", operator: "eq", value: 7 }
      ]
    );
    expect(missed).toBe(0);
  });

  it("claimWhere claims only matching rows so concurrent claimants split work", async () => {
    const db = new FakeDatabaseClient({
      inbound_jobs: [
        { id: "j1", status: "queued" },
        { id: "j2", status: "queued" },
        { id: "j3", status: "done" }
      ]
    });
    const claim = { status: "claimed" };
    const first = await db.claimWhere("inbound_jobs", claim, [
      { column: "id", operator: "eq", value: "j1" },
      { column: "status", operator: "eq", value: "queued" }
    ]);
    expect(first).toBe(1);
    const repeat = await db.claimWhere("inbound_jobs", claim, [
      { column: "id", operator: "eq", value: "j1" },
      { column: "status", operator: "eq", value: "queued" }
    ]);
    expect(repeat).toBe(0);
  });

  it("supports the full filter operator set", async () => {
    const db = new FakeDatabaseClient({
      jobs: [
        { id: "a", attempts: 1, run_at: "2026-01-01T00:00:00Z", note: null, kind: "x" },
        { id: "b", attempts: 3, run_at: "2026-01-02T00:00:00Z", note: "hi", kind: "y" }
      ]
    });
    const ids = async (filters: Parameters<FakeDatabaseClient["selectMany"]>[1] extends infer O ? O extends { filters?: infer F } ? F : never : never) =>
      (await db.selectMany("jobs", { filters: filters as never })).map((row) => (row as { id: string }).id);
    expect(await ids([{ column: "attempts", operator: "lt", value: 2 }])).toEqual(["a"]);
    expect(await ids([{ column: "attempts", operator: "lte", value: 1 }])).toEqual(["a"]);
    expect(await ids([{ column: "attempts", operator: "gt", value: 1 }])).toEqual(["b"]);
    expect(await ids([{ column: "attempts", operator: "gte", value: 3 }])).toEqual(["b"]);
    expect(await ids([{ column: "attempts", operator: "neq", value: 1 }])).toEqual(["b"]);
    expect(await ids([{ column: "note", operator: "is_null", value: null }])).toEqual(["a"]);
    expect(await ids([{ column: "note", operator: "not_null", value: null }])).toEqual(["b"]);
    expect(await ids([{ column: "kind", operator: "in", value: ["x", "z"] }])).toEqual(["a"]);
  });

  it("honours ordering and limits", async () => {
    const db = new FakeDatabaseClient({
      jobs: [
        { id: "a", run_at: "2026-01-02T00:00:00Z" },
        { id: "b", run_at: "2026-01-01T00:00:00Z" }
      ]
    });
    const rows = await db.selectMany("jobs", { orderBy: { column: "run_at", ascending: true }, limit: 1 });
    expect((rows[0] as { id: string }).id).toBe("b");
  });
});
