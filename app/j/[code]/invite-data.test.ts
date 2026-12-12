import { afterEach, describe, expect, it, vi } from "vitest";
import { games, players } from "@/lib/db";
import { MockMemoryDatabaseClient } from "@/lib/linq/testing/memory-db";
import { readInviteGame } from "./invite-data";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("readInviteGame", () => {
  it("validates the code against the database and returns the real player count", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "AB12", name: "Flat four", state: "OPEN" }, db);
    await players.create(
      { game_id: game.id, handle: "+447700900111", display_name: "Asha", joined_via: "sms_link" },
      db
    );
    await players.create(
      { game_id: game.id, handle: "+447700900222", display_name: "Ben", joined_via: "manual" },
      db
    );

    const result = await readInviteGame("ab12", db);
    expect(result).toEqual({
      status: "found",
      game: {
        code: "AB12",
        name: "Flat four",
        state: "OPEN",
        playerCount: 2,
        mock: false
      }
    });
    expect(JSON.stringify(result)).not.toContain("+447700900");
  });

  it("returns not-found for an unknown or malformed code", async () => {
    const db = new MockMemoryDatabaseClient();
    await expect(readInviteGame("NOPE", db)).resolves.toEqual({ status: "not-found" });
    await expect(readInviteGame("bad code", db)).resolves.toEqual({ status: "not-found" });
  });

  it("uses the labelled MOCK fixture only in DEMO_MODE", async () => {
    const db = new MockMemoryDatabaseClient();
    vi.stubEnv("DEMO_MODE", "false");
    await expect(readInviteGame("MOCK", db)).resolves.toEqual({ status: "not-found" });

    vi.stubEnv("DEMO_MODE", "true");
    const result = await readInviteGame("MOCK", db);
    expect(result.status).toBe("found");
    if (result.status === "found") {
      expect(result.game.mock).toBe(true);
      expect(result.game.name).toContain("MOCK");
    }
  });
});
