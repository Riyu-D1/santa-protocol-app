import { describe, expect, it } from "vitest";
import { isOptedOut, liftOptOut, recordOptOut } from "./opt-outs";
import { erasePersonalDataByPhone } from "./delete";
import { hashPhone } from "./phone-crypto";
import { createFakeDb } from "./testing/fake-db";

const phone = "+15550101234";

function seedGame(db: ReturnType<typeof createFakeDb>) {
  db.tables.set("games", [
    { id: "game-1", exchange_date: null, created_at: "2026-12-01T00:00:00Z", purged_at: null }
  ]);
  db.tables.set("players", [
    { id: "p1", game_id: "game-1", handle: phone, display_name: "Sam", dm_chat_id: "chat-1", state: "JOINED" }
  ]);
  db.tables.set("wishes", [
    { id: "w1", game_id: "game-1", player_id: "p1", likes: ["tea"], dislikes: [], notes: "size M", sizes_json: { shirt: "M" }, raw_ref: "ref", vision_summary: "summary" }
  ]);
  db.tables.set("messages", [
    { id: "m1", game_id: "game-1", player_id: "p1", direction: "in", body_redacted: "hello…" },
    { id: "m2", game_id: "game-1", player_id: null, direction: "out", body_redacted: "welcome…" }
  ]);
}

describe("suppression list", () => {
  it("adds, detects and removes suppression without storing raw numbers", async () => {
    const db = createFakeDb();
    expect(await isOptedOut(phone, db)).toBe(false);
    await recordOptOut(phone, "keyword_stop", db);
    expect(await isOptedOut(phone, db)).toBe(true);
    const rows = db.tables.get("opt_outs") ?? [];
    expect(rows).toHaveLength(1);
    expect(rows[0].handle_hash).toBe(hashPhone(phone));
    expect(JSON.stringify(rows)).not.toContain("5550101234");
    expect(rows[0].handle_last4).toBe("1234");

    await liftOptOut(phone, db);
    expect(await isOptedOut(phone, db)).toBe(false);
    await recordOptOut(phone, "keyword_stop", db);
    expect(await isOptedOut(phone, db)).toBe(true);
    expect(db.tables.get("opt_outs")).toHaveLength(1);
  });
});

describe("erasePersonalDataByPhone", () => {
  it("scrubs player, wishes and messages, and suppresses the number", async () => {
    const db = createFakeDb();
    seedGame(db);
    const result = await erasePersonalDataByPhone(phone, db);
    expect(result.playersErased).toBe(1);

    const player = (db.tables.get("players") ?? [])[0];
    expect(player.handle).toMatch(/^deleted:/);
    expect(player.display_name).toBe("Deleted user");
    expect(player.dm_chat_id).toBeNull();
    expect(player.state).toBe("LEFT");

    const wish = (db.tables.get("wishes") ?? [])[0];
    expect(wish.likes).toEqual([]);
    expect(wish.notes).toBeNull();
    expect(wish.sizes_json).toEqual({});

    const inbound = (db.tables.get("messages") ?? []).find((row) => row.id === "m1");
    expect(inbound?.body_redacted).toBe("[deleted]");

    expect(await isOptedOut(phone, db)).toBe(true);
    expect(await db.count("deletion_requests")).toBe(1);
    expect(JSON.stringify([...db.tables.values()])).not.toContain("5550101234");
  });
});

describe("repeat deletion cycles", () => {
  it("a second join-and-delete in the same game never collides tombstones", async () => {
    const db = createFakeDb();
    seedGame(db);
    await erasePersonalDataByPhone(phone, db);
    // Player opts back in and rejoins the same game: new row, same raw handle.
    const rows = db.tables.get("players") ?? [];
    rows.push({ id: "p2", game_id: "game-1", handle: phone, display_name: "Sam", dm_chat_id: "chat-9", state: "JOINED" });
    const result = await erasePersonalDataByPhone(phone, db);
    expect(result.playersErased).toBe(1);
    const handles = (db.tables.get("players") ?? []).map((row) => row.handle);
    expect(new Set(handles).size).toBe(handles.length);
    expect(handles.every((handle) => String(handle).startsWith("deleted:"))).toBe(true);
  });
});
