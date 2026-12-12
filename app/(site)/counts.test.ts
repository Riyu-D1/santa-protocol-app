import { describe, expect, it } from "vitest";
import type { DatabaseClient } from "@/lib/db/client";
import { formatCount, loadLiveCounts, loadOpenGameCode } from "./counts";

const openGame = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "AB12",
  name: "Office",
  organiser_player_id: null,
  state: "OPEN",
  budget_minor: 2000,
  currency: "gbp",
  exchange_date: null,
  join_deadline: null,
  group_chat_id: null,
  budget_poll_message_id: null,
  rules_json: {},
  is_demo: false,
  ref_code: "refcode1234",
  referred_by_game_id: null,
  created_at: "2026-12-12T00:00:00.000Z",
  updated_at: "2026-12-12T00:00:00.000Z"
};

function client(partial: Partial<DatabaseClient>): DatabaseClient {
  return partial as DatabaseClient;
}

describe("live counts", () => {
  it("formats a real zero without padding", () => {
    expect(formatCount(0)).toBe("0");
    expect(formatCount(1200)).toBe("1,200");
  });

  it("reads game and player totals from the database", async () => {
    const counts = await loadLiveCounts(
      client({
        count: async (table) => (table === "games" ? 4 : 9)
      })
    );
    expect(counts).toEqual({ games: 4, players: 9, read: true });
  });

  it("fails closed to zero when the database cannot be read", async () => {
    const counts = await loadLiveCounts(
      client({
        count: async () => {
          throw new Error("missing env");
        }
      })
    );
    expect(counts).toEqual({ games: 0, players: 0, read: false });
  });

  it("uses the newest open game code and ignores a bad code", async () => {
    const code = await loadOpenGameCode(
      client({
        selectMany: async () => [openGame, { ...openGame, code: "OLDER" }]
      })
    );
    expect(code).toBe("AB12");

    const missing = await loadOpenGameCode(
      client({
        selectMany: async () => [{ ...openGame, code: "has space" }]
      })
    );
    expect(missing).toBeNull();
  });
});
