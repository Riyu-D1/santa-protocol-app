import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, beforeEach } from "vitest";
import type { DatabaseClient, DbFilter, SelectManyOptions } from "../../db/client";
import { clearListingCache, suggest, type ScoutIdea } from "./index";
import type { LuxorSearchClient } from "./luxor/client";
import fixture from "./luxor/fixtures/sandbox-output.MOCK.json";

const gameId = "11111111-1111-4111-8111-111111111111";
const giverId = "22222222-2222-4222-8222-222222222222";
const receiverId = "33333333-3333-4333-8333-333333333333";
const otherReceiverId = "44444444-4444-4444-8444-444444444444";
const otherGiverId = "55555555-5555-4555-8555-555555555555";

type Row = Record<string, unknown>;

class MemoryDatabaseClient implements DatabaseClient {
  private readonly tables = new Map<string, Row[]>();

  seed(table: string, row: Row): void {
    const rows = this.tables.get(table) ?? [];
    rows.push(row);
    this.tables.set(table, rows);
  }

  private rows(table: string): Row[] {
    const rows = this.tables.get(table) ?? [];
    this.tables.set(table, rows);
    return rows;
  }

  async insert(table: string, values: object): Promise<unknown> {
    const now = "2026-12-12T12:00:00.000Z";
    const row = { id: randomUUID(), created_at: now, updated_at: now, ...values };
    this.rows(table).push(row);
    return structuredClone(row);
  }

  async insertMany(table: string, values: object[]): Promise<unknown[]> {
    const inserted: unknown[] = [];
    for (const value of values) inserted.push(await this.insert(table, value));
    return inserted;
  }

  async selectById(table: string, id: string): Promise<unknown | null> {
    return this.rows(table).find((row) => row.id === id) ?? null;
  }

  async selectOneBy(table: string, column: string, value: string | number | boolean): Promise<unknown | null> {
    return this.rows(table).find((row) => row[column] === value) ?? null;
  }

  async selectMany(table: string, options: SelectManyOptions = {}): Promise<unknown[]> {
    return this.rows(table).filter((row) => (options.filters ?? []).every((filter) => matches(row, filter)));
  }

  async updateById(): Promise<unknown | null> {
    return null;
  }

  async updateByColumn(): Promise<unknown | null> {
    return null;
  }

  async count(): Promise<number> {
    return 0;
  }
}

function matches(row: Row, filter: DbFilter): boolean {
  if (filter.operator === "eq") return row[filter.column] === filter.value;
  if (filter.operator === "not_null") return row[filter.column] !== null && row[filter.column] !== undefined;
  return false;
}

function stamp(row: Row): Row {
  return { created_at: "2026-12-12T11:00:00.000Z", updated_at: "2026-12-12T11:00:00.000Z", ...row };
}

function seedGame(client: MemoryDatabaseClient, budgetMinor = 2000): void {
  client.seed(
    "games",
    stamp({
      id: gameId,
      code: "NOEL",
      name: "MOCK office draw",
      organiser_player_id: null,
      state: "INTERVIEWING",
      budget_minor: budgetMinor,
      currency: "gbp",
      exchange_date: null,
      join_deadline: null,
      group_chat_id: null,
      budget_poll_message_id: null,
      rules_json: {},
      is_demo: true,
      ref_code: "mock-ref-noel",
      referred_by_game_id: null
    })
  );
  client.seed(
    "assignments",
    stamp({
      id: "66666666-6666-4666-8666-666666666666",
      game_id: gameId,
      giver_id: giverId,
      receiver_id: receiverId,
      drawn_at: "2026-12-12T11:00:00.000Z",
      seed: "MOCK"
    })
  );
  client.seed(
    "assignments",
    stamp({
      id: "77777777-7777-4777-8777-777777777777",
      game_id: gameId,
      giver_id: otherGiverId,
      receiver_id: otherReceiverId,
      drawn_at: "2026-12-12T11:00:00.000Z",
      seed: "MOCK"
    })
  );
  client.seed(
    "wishes",
    stamp({
      id: "88888888-8888-4888-8888-888888888888",
      game_id: gameId,
      player_id: receiverId,
      likes: ["wool socks"],
      dislikes: ["motorbike helmet"],
      sizes_json: {},
      notes: "MOCK wish",
      source: "text",
      raw_ref: null,
      vision_summary: null
    })
  );
  client.seed(
    "wishes",
    stamp({
      id: "99999999-9999-4999-8999-999999999999",
      game_id: gameId,
      player_id: otherReceiverId,
      likes: ["motorbike helmet"],
      dislikes: [],
      sizes_json: {},
      notes: "MOCK other wish",
      source: "text",
      raw_ref: null,
      vision_summary: null
    })
  );
}

describe("Gift Scout budget cap", () => {
  beforeEach(() => {
    clearListingCache();
  });

  it("drops prices over the cap, refuses invented links, and marks MOCK fillers", async () => {
    const client = new MemoryDatabaseClient();
    seedGame(client, 2000);
    let seenLikes: string[] = [];

    const ideas = await suggest(gameId, giverId, {
      client,
      listings: { apiKey: null },
      generateIdeas: async (request) => {
        seenLikes = request.likes;
        const overBudget: ScoutIdea = {
          title: "Cashmere throw",
          why: "Too dear for this round.",
          est_price_minor: 9000,
          currency: "gbp",
          url: "https://example.com/invented",
          source: "llm",
          is_mock: false
        };
        const atCap: ScoutIdea = {
          title: "Wool walking socks",
          why: "They like wool socks.",
          est_price_minor: 2000,
          currency: "gbp",
          url: "https://shop.example/not-real",
          source: "llm",
          is_mock: false
        };
        return [overBudget, atCap];
      }
    });

    expect(seenLikes).toEqual(["wool socks"]);
    expect(ideas.length).toBeGreaterThanOrEqual(3);
    expect(ideas.length).toBeLessThanOrEqual(5);
    expect(ideas.every((idea) => idea.est_price_minor <= 2000)).toBe(true);
    expect(ideas.every((idea) => idea.url === null)).toBe(true);
    expect(ideas.some((idea) => idea.title === "Cashmere throw")).toBe(false);
    expect(ideas.some((idea) => idea.title === "Wool walking socks" && idea.est_price_minor === 2000)).toBe(true);
    expect(ideas.some((idea) => idea.is_mock)).toBe(true);
    expect(ideas.some((idea) => idea.title.toLowerCase().includes("motorbike"))).toBe(false);
  });

  it("uses MOCK ideas when no model is configured", async () => {
    const previousKey = process.env.OPENAI_API_KEY;
    const previousModel = process.env.OPENAI_MODEL;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_MODEL;
    try {
      const client = new MemoryDatabaseClient();
      seedGame(client, 1500);
      const ideas = await suggest(gameId, giverId, {
        client,
        listings: { apiKey: null }
      });
      expect(ideas).toHaveLength(3);
      expect(ideas.every((idea) => idea.is_mock && idea.url === null)).toBe(true);
      expect(ideas.every((idea) => idea.est_price_minor <= 1500 && idea.currency === "gbp")).toBe(true);
      expect(ideas.map((idea) => idea.title).join(" ")).toContain("wool socks");
    } finally {
      if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = previousKey;
      if (previousModel === undefined) delete process.env.OPENAI_MODEL;
      else process.env.OPENAI_MODEL = previousModel;
    }
  });

  it("stores a MOCK sandbox listing only when it is inside the budget", async () => {
    const client = new MemoryDatabaseClient();
    seedGame(client, 2000);
    let creates = 0;
    let terminated = 0;
    const logs: string[] = [];
    const sandbox: LuxorSearchClient = {
      async create() {
        creates += 1;
        return {
          id: fixture.sessionId,
          async writeFile() {},
          async exec() {
            return { exitCode: 0, stdout: JSON.stringify(fixture), stderr: "" };
          },
          async readFile() {
            return "";
          },
          async terminate() {
            terminated += 1;
          }
        };
      }
    };

    const draft = async (): Promise<ScoutIdea[]> => [
      {
        title: "Wool walking socks",
        why: "They like wool socks.",
        est_price_minor: 1500,
        currency: "gbp",
        url: null,
        source: "llm",
        is_mock: true
      },
      {
        title: "Board game",
        why: "A backup if the socks sell out.",
        est_price_minor: 1500,
        currency: "gbp",
        url: null,
        source: "llm",
        is_mock: true
      },
      {
        title: "Pocket sketchbook",
        why: "Small enough for the budget.",
        est_price_minor: 800,
        currency: "gbp",
        url: null,
        source: "llm",
        is_mock: true
      }
    ];

    const first = await suggest(gameId, giverId, {
      client,
      generateIdeas: draft,
      listings: { client: sandbox, apiKey: "lx_test", simulated: true, log: (line) => logs.push(line) }
    });
    const second = await suggest(gameId, giverId, {
      client,
      generateIdeas: draft,
      listings: { client: sandbox, apiKey: "lx_test", simulated: true, log: (line) => logs.push(line) }
    });

    const socks = first.find((idea) => idea.title === "Wool walking socks");
    const game = first.find((idea) => idea.title === "Board game");
    expect(socks?.url).toBe("https://www.johnlewis.com/wool-walking-socks/p123");
    expect(socks?.est_price_minor).toBe(1200);
    expect(socks?.source).toBe("search");
    expect(socks?.is_mock).toBe(true);
    expect(game?.url).toBeNull();
    expect(game?.est_price_minor).toBe(1500);
    expect(first.every((idea) => idea.est_price_minor <= 2000 && idea.is_mock)).toBe(true);
    expect(creates).toBe(1);
    expect(terminated).toBe(1);
    expect(second[0]?.title).toBe(first[0]?.title);
    expect(logs.some((line) => line.includes(fixture.sessionId))).toBe(true);
    expect(logs.some((line) => line.includes(fixture.screenshotPath))).toBe(true);
    expect(logs.some((line) => line.includes(fixture.opened[0] ?? ""))).toBe(true);
    expect(readFileSync(new URL("./luxor/fixtures/sandbox-output.MOCK.json", import.meta.url), "utf8")).toContain(
      '"label": "MOCK"'
    );
  });
});
