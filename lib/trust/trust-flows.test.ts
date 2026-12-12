import { describe, expect, it } from "vitest";
import { addSuppression, isSuppressed, removeSuppression } from "./suppression";
import { erasePersonalDataByPhone, purgeExpiredPersonalData } from "./delete";
import { handleTrustKeyword } from "./inbound";
import { hashPhone } from "./phone-crypto";
import { createFakeDb } from "./testing/fake-db";

const phone = "+15550101234";

function seedGame(db: ReturnType<typeof createFakeDb>) {
  db.tables.set("games", [
    { id: "game-1", exchange_date: null, created_at: "2026-12-01T00:00:00Z", purged_at: null }
  ]);
  db.tables.set("players", [
    { id: "p1", game_id: "game-1", handle: phone, display_name: "Sam", dm_chat_id: "chat-1", state: "CONSENTED" }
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
    expect(await isSuppressed(phone, db)).toBe(false);
    await addSuppression(phone, "keyword_stop", db);
    expect(await isSuppressed(phone, db)).toBe(true);
    const rows = db.tables.get("opt_outs") ?? [];
    expect(rows).toHaveLength(1);
    expect(rows[0].handle_hash).toBe(hashPhone(phone));
    expect(JSON.stringify(rows)).not.toContain("5550101234");
    expect(rows[0].handle_last4).toBe("1234");

    await removeSuppression(phone, db);
    expect(await isSuppressed(phone, db)).toBe(false);
    await addSuppression(phone, "keyword_stop", db);
    expect(await isSuppressed(phone, db)).toBe(true);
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

    expect(await isSuppressed(phone, db)).toBe(true);
    expect(await db.count("deletion_requests")).toBe(1);
    expect(JSON.stringify([...db.tables.values()])).not.toContain("5550101234");
  });
});

describe("purgeExpiredPersonalData", () => {
  it("purges games past retention and is idempotent", async () => {
    const db = createFakeDb();
    db.tables.set("games", [
      { id: "old", exchange_date: "2026-09-01T00:00:00Z", created_at: "2026-08-01T00:00:00Z", purged_at: null },
      { id: "fresh", exchange_date: "2026-12-25T00:00:00Z", created_at: "2026-12-01T00:00:00Z", purged_at: null }
    ]);
    db.tables.set("players", [
      { id: "p1", game_id: "old", handle: phone, display_name: "Sam", dm_chat_id: "c" },
      { id: "p2", game_id: "fresh", handle: "+447700900123", display_name: "Alex", dm_chat_id: "c2" }
    ]);
    db.tables.set("messages", [
      { id: "m1", game_id: "old", player_id: "p1", direction: "in", body_redacted: "hi" }
    ]);
    const now = new Date("2026-12-10T00:00:00Z");
    const first = await purgeExpiredPersonalData(db, { now });
    expect(first.gamesPurged).toBe(1);
    expect(first.playersScrubbed).toBe(1);

    const oldPlayer = (db.tables.get("players") ?? []).find((row) => row.id === "p1");
    expect(oldPlayer?.handle).toMatch(/^purged:/);
    const freshPlayer = (db.tables.get("players") ?? []).find((row) => row.id === "p2");
    expect(freshPlayer?.handle).toBe("+447700900123");

    const second = await purgeExpiredPersonalData(db, { now });
    expect(second.gamesPurged).toBe(0);
    expect(second.playersScrubbed).toBe(0);
  });

  it("falls back to created_at for games without an exchange date", async () => {
    const db = createFakeDb();
    db.tables.set("games", [
      { id: "undated", exchange_date: null, created_at: "2026-08-01T00:00:00Z", purged_at: null }
    ]);
    db.tables.set("players", []);
    db.tables.set("messages", []);
    const result = await purgeExpiredPersonalData(db, { now: new Date("2026-12-10T00:00:00Z") });
    expect(result.gamesPurged).toBe(1);
  });
});

describe("handleTrustKeyword", () => {
  function setup() {
    const db = createFakeDb();
    seedGame(db);
    const sent: Array<{ chatId: string; text: string }> = [];
    return {
      db,
      sent,
      deps: {
        db,
        sendText: async (input: { chatId: string; text: string }) => {
          sent.push(input);
        }
      }
    };
  }

  it("STOP suppresses globally, marks left and confirms", async () => {
    const { db, sent, deps } = setup();
    let markedLeft = false;
    const consumed = await handleTrustKeyword(
      { chatId: "chat-1", senderHandle: phone, text: "STOP" },
      { ...deps, markLeft: async () => { markedLeft = true; } }
    );
    expect(consumed).toBe(true);
    expect(markedLeft).toBe(true);
    expect(await isSuppressed(phone, db)).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toMatch(/opted out/i);
  });

  it("STOP works for someone not in any game", async () => {
    const { db, sent, deps } = setup();
    const consumed = await handleTrustKeyword({ chatId: "c", senderHandle: "+447700900999", text: "quit" }, deps);
    expect(consumed).toBe(true);
    expect(await isSuppressed("+447700900999", db)).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it("START lifts suppression", async () => {
    const { db, deps } = setup();
    await addSuppression(phone, "keyword_stop", db);
    const consumed = await handleTrustKeyword({ chatId: "chat-1", senderHandle: phone, text: "START" }, deps);
    expect(consumed).toBe(true);
    expect(await isSuppressed(phone, db)).toBe(false);
  });

  it("HELP sends help and nothing else", async () => {
    const { db, sent, deps } = setup();
    await handleTrustKeyword({ chatId: "chat-1", senderHandle: phone, text: "help" }, deps);
    expect(sent[0].text).toMatch(/STOP to opt out/);
    expect(await isSuppressed(phone, db)).toBe(false);
  });

  it("DELETE ME is refused mid-game, then erases after the player has left", async () => {
    const { db, sent, deps } = setup();
    const consumed = await handleTrustKeyword({ chatId: "chat-1", senderHandle: phone, text: "delete me" }, deps);
    expect(consumed).toBe(true);
    // Spec 2.2: refuse while mid-game until they LEAVE.
    expect(sent[0].text).toMatch(/LEAVE first/i);
    expect((db.tables.get("players") ?? [])[0].handle).toBe(phone);

    const rows = db.tables.get("players") ?? [];
    rows[0].state = "LEFT";
    sent.length = 0;
    await handleTrustKeyword({ chatId: "chat-1", senderHandle: phone, text: "delete me" }, deps);
    expect(sent[0].text).toMatch(/erased/i);
    expect(rows[0].handle).toMatch(/^deleted:/);
    expect(await isSuppressed(phone, db)).toBe(true);
  });

  it("ordinary messages are not consumed", async () => {
    const { deps } = setup();
    const consumed = await handleTrustKeyword({ chatId: "chat-1", senderHandle: phone, text: "what size is Sam?" }, deps);
    expect(consumed).toBe(false);
  });
});

describe("repeat deletion cycles", () => {
  it("a second join-and-delete in the same game never collides tombstones", async () => {
    const db = createFakeDb();
    seedGame(db);
    await erasePersonalDataByPhone(phone, db);
    // Player opts back in and rejoins the same game: new row, same raw handle.
    const rows = db.tables.get("players") ?? [];
    rows.push({ id: "p2", game_id: "game-1", handle: phone, display_name: "Sam", dm_chat_id: "chat-9", state: "CONSENTED" });
    const result = await erasePersonalDataByPhone(phone, db);
    expect(result.playersErased).toBe(1);
    const handles = (db.tables.get("players") ?? []).map((row) => row.handle);
    expect(new Set(handles).size).toBe(handles.length);
    expect(handles.every((handle) => String(handle).startsWith("deleted:"))).toBe(true);
  });
});
