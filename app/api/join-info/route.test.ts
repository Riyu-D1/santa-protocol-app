import { describe, expect, it } from "vitest";
import type { DatabaseClient } from "@/lib/db";
import type { Game } from "@/lib/types";
import { readJoinInfo } from "./read";
import { GET } from "./route";

function game(overrides: Partial<Game> = {}): Game {
  return {
    id: "00000000-0000-4000-8000-0000000000a1",
    code: "AB12",
    name: "Flat four",
    organiser_player_id: null,
    state: "OPEN",
    budget_minor: 0,
    currency: "usd",
    exchange_date: null,
    join_deadline: null,
    group_chat_id: null,
    budget_poll_message_id: null,
    rules_json: {},
    is_demo: false,
    ref_code: "ref-flat-four",
    referred_by_game_id: null,
    host_handle: null,
    version: 1,
    finished_at: null,
    cancelled_at: null,
    viewer_token_hash: null,
    show_pairs: false,
    group_ref: null,
    player_cap: 30,
    draw_announced_at: null,
    drawn_at: null,
    purged_at: null,
    created_at: "2026-12-12T10:00:00.000Z",
    updated_at: "2026-12-12T10:00:00.000Z",
    ...overrides
  };
}

function client(rows: Game[]): DatabaseClient {
  const match = (row: Game, column: string, value: unknown) => (row as unknown as Record<string, unknown>)[column] === value;
  return {
    async insert() {
      throw new Error("no writes");
    },
    async insertMany() {
      throw new Error("no writes");
    },
    async selectById() {
      return null;
    },
    async selectOneBy(_table, column, value) {
      return rows.find((row) => match(row, column, value)) ?? null;
    },
    async selectMany(_table, options) {
      return rows.filter((row) =>
        (options?.filters ?? []).every((filter) =>
          filter.operator === "eq" ? match(row, filter.column, filter.value) : row.referred_by_game_id !== null
        )
      );
    },
    async updateById() {
      return null;
    },
    async updateByColumn() {
      return null;
    },
    async count() {
      return 0;
    }
  };
}

describe("readJoinInfo", () => {
  it("returns the game name only for a known ref", async () => {
    const body = await readJoinInfo("ref-flat-four", client([game()]));
    expect(body.referral).toEqual({ gameName: "Flat four" });
    // Privacy lockdown: never returns another person's open game code.
    expect(body.openGameCode).toBeNull();
    expect(Object.keys(body.referral ?? {})).toEqual(["gameName"]);
    const json = JSON.stringify(body);
    expect(json).not.toMatch(/player|handle|assignment|pair|giver/i);
  });

  it("returns a normal payload when the ref is unknown", async () => {
    const body = await readJoinInfo("missing-ref", client([game()]));
    expect(body.referral).toBeNull();
    expect(body.openGameCode).toBeNull();
  });
});

describe("GET /api/join-info", () => {
  it("stays public and empty when the database is not configured", async () => {
    const response = await GET(new Request("http://localhost/api/join-info?ref=anything"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.referral).toBeNull();
    expect(body.openGameCode).toBeNull();
    expect(body.database).toBe("unavailable");
    expect(body).not.toHaveProperty("players");
    expect(body).not.toHaveProperty("pairs");
  });
});
