import { describe, expect, it, vi } from "vitest";
import { isOptedOut, liftOptOut, recordOptOut } from "./opt-outs";
import { assessDeleteMe, performDeleteMe } from "./erase";
import { runRetentionSweep } from "./retention";
import { handleHash } from "./handles";
import { createFakeDb } from "./testing/fake-db";

const handle = "+15550101234";

describe("opt_outs store (spec 2.7)", () => {
  it("keys rows by salted hash and never stores raw handles", async () => {
    const db = createFakeDb();
    await recordOptOut(handle, "keyword_stop", db);
    expect(await isOptedOut(handle, db)).toBe(true);
    const rows = db.tables.get("opt_outs") ?? [];
    expect(rows).toHaveLength(1);
    expect(rows[0].handle_hash).toBe(handleHash(handle));
    expect(JSON.stringify(rows)).not.toContain("5550101234");
  });

  it("stays opted out across re-records and lifts only on START", async () => {
    const db = createFakeDb();
    await recordOptOut(handle, "keyword_stop", db);
    await liftOptOut(handle, db);
    expect(await isOptedOut(handle, db)).toBe(false);
    await recordOptOut(handle, "keyword_stop", db);
    expect(await isOptedOut(handle, db)).toBe(true);
    expect(db.tables.get("opt_outs")).toHaveLength(1);
  });

  it("an opted-out number stays blocked even after its rows are deleted elsewhere", async () => {
    // The store keys by hash with no foreign keys: nothing in erasure or
    // retention can remove the block, which is the point of the spec design.
    const db = createFakeDb();
    await recordOptOut(handle, "delete_me", db);
    db.tables.set("players", []);
    expect(await isOptedOut(handle, db)).toBe(true);
  });
});

describe("assessDeleteMe (spec 2.2: refuse mid-game until LEAVE)", () => {
  function seedDb(state: string, gameState: string) {
    const db = createFakeDb();
    db.tables.set("games", [{ id: "g1", state: gameState, created_at: "2026-12-01T00:00:00Z" }]);
    db.tables.set("players", [{ id: "p1", game_id: "g1", handle, state, display_name: "Sam" }]);
    return db;
  }

  it("refuses while active in an OPEN game", async () => {
    const result = await assessDeleteMe(handle, seedDb("CONSENTED", "OPEN"));
    expect(result.outcome).toBe("must_leave_first");
    expect(result.activeGames).toBe(1);
  });

  it("refuses while active in a DRAWN game", async () => {
    const result = await assessDeleteMe(handle, seedDb("CONSENTED", "DRAWN"));
    expect(result.outcome).toBe("must_leave_first");
  });

  it("allows once LEFT even though the game is still OPEN", async () => {
    const result = await assessDeleteMe(handle, seedDb("LEFT", "OPEN"));
    expect(result.outcome).toBe("erased");
  });

  it("allows when the game is in a terminal state", async () => {
    const result = await assessDeleteMe(handle, seedDb("CONSENTED", "FINISHED"));
    expect(result.outcome).toBe("erased");
  });

  it("reports no_data for an unknown handle", async () => {
    const result = await assessDeleteMe("+447700900999", createFakeDb());
    expect(result.outcome).toBe("no_data");
  });
});

describe("performDeleteMe", () => {
  it("uses the SQL erasure when the RPC channel is available", async () => {
    const db = createFakeDb();
    db.tables.set("games", [{ id: "g1", state: "FINISHED", created_at: "2026-12-01T00:00:00Z" }]);
    db.tables.set("players", [{ id: "p1", game_id: "g1", handle, state: "LEFT", display_name: "Sam" }]);
    const rpc = { rpc: vi.fn(async () => ({ players: 1 })) };
    const result = await performDeleteMe(handle, { db, rpc });
    expect(result.outcome).toBe("erased");
    expect(rpc.rpc).toHaveBeenCalledWith("privacy_erase_handle", { target_handle: handle });
    expect(await isOptedOut(handle, db)).toBe(true);
  });

  it("never erases mid-game even when forced through performDeleteMe", async () => {
    const db = createFakeDb();
    db.tables.set("games", [{ id: "g1", state: "OPEN", created_at: "2026-12-01T00:00:00Z" }]);
    db.tables.set("players", [{ id: "p1", game_id: "g1", handle, state: "CONSENTED", display_name: "Sam" }]);
    const rpc = { rpc: vi.fn(async () => ({})) };
    const result = await performDeleteMe(handle, { db, rpc });
    expect(result.outcome).toBe("must_leave_first");
    expect(rpc.rpc).not.toHaveBeenCalled();
  });
});

describe("runRetentionSweep", () => {
  it("invokes the privacy_retention_sweep SQL function", async () => {
    const rpc = { rpc: vi.fn(async () => ({ terminal_games: 2 })) };
    const result = await runRetentionSweep({ rpc });
    expect(rpc.rpc).toHaveBeenCalledWith("privacy_retention_sweep", {});
    expect(result).toEqual({ terminal_games: 2 });
  });
});
