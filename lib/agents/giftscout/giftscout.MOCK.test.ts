import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { DatabaseClient, DbFilter, SelectManyOptions } from "../../db/client";
import { scoutGiver, suggest, type ScoutIdea } from "./index";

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
  it("drops prices over the cap, refuses invented links, and marks MOCK fillers", async () => {
    const client = new MemoryDatabaseClient();
    seedGame(client, 2000);
    let seenLikes: string[] = [];

    const ideas = await suggest(gameId, giverId, {
      client,
      reply: async () => null,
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

  it("skips Luxor until W6 exports runGiftScoutInSandbox", async () => {
    const client = new MemoryDatabaseClient();
    seedGame(client, 2000);
    const ideas = await suggest(gameId, giverId, {
      client,
      reply: async () => null,
      generateIdeas: async () => [
        {
          title: "Wool walking socks",
          why: "They like wool socks.",
          est_price_minor: 1200,
          currency: "gbp",
          url: "https://example.com/invented",
          source: "llm",
          is_mock: true
        },
        {
          title: "Pocket sketchbook",
          why: "A small extra.",
          est_price_minor: 800,
          currency: "gbp",
          url: null,
          source: "llm",
          is_mock: true
        },
        {
          title: "Tea towel",
          why: "Useful and inside the budget.",
          est_price_minor: 600,
          currency: "gbp",
          url: null,
          source: "llm",
          is_mock: true
        }
      ]
    });
    expect(ideas.every((idea) => idea.url === null)).toBe(true);
    expect(ideas.every((idea) => idea.est_price_minor <= 2000)).toBe(true);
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
        reply: async () => null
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
});

function threeIdeas(): ScoutIdea[] {
  return [
    {
      title: "Wool walking socks",
      why: "They like wool socks.",
      est_price_minor: 1200,
      currency: "gbp",
      url: null,
      source: "llm",
      is_mock: true
    },
    {
      title: "Pocket sketchbook",
      why: "A small extra.",
      est_price_minor: 800,
      currency: "gbp",
      url: null,
      source: "llm",
      is_mock: true
    },
    {
      title: "Tea towel",
      why: "Useful and inside the budget.",
      est_price_minor: 600,
      currency: "gbp",
      url: null,
      source: "llm",
      is_mock: true
    }
  ];
}

describe("Gift Scout scoutGiver run", () => {
  it("saves the ideas and returns the composed bubble from a single composition", async () => {
    const client = new MemoryDatabaseClient();
    seedGame(client, 2000);
    const reply = vi.fn(async () => ({
      text: "Three ideas under the budget. Text STOP if you want to leave.\n1. Wool walking socks, £12.00\n2. Pocket sketchbook, £8.00\n3. Tea towel, £6.00",
      telemetry: {
        provider: "nebius" as const,
        model: "mock-model",
        latencyMs: 5,
        tokensPerSec: 10,
        promptTokens: 1,
        completionTokens: 1,
        at: new Date().toISOString()
      }
    }));

    const run = await scoutGiver(gameId, giverId, {
      client,
      reply,
      generateIdeas: async () => threeIdeas()
    });

    expect(run.ideas).toHaveLength(3);
    expect(reply).toHaveBeenCalledTimes(1);
    expect(run.message).toContain("Wool walking socks");
    expect(run.message).toContain("£12.00");
    const savedRows = await client.selectMany("gift_ideas", { filters: [{ column: "giver_id", operator: "eq", value: giverId }] });
    expect(savedRows).toHaveLength(3);
  });

  it("falls back to the deterministic bubble when no reply model answers", async () => {
    const client = new MemoryDatabaseClient();
    seedGame(client, 2000);

    const run = await scoutGiver(gameId, giverId, {
      client,
      reply: async () => null,
      generateIdeas: async () => threeIdeas()
    });

    expect(run.message).toContain("Three ideas under the budget, and jolly good ones.");
    expect(run.message).toContain("Wool walking socks");
    expect(run.message).not.toMatch(/https?:\/\//);
  });

  it("falls back to the deterministic bubble when the reply provider errors", async () => {
    const client = new MemoryDatabaseClient();
    seedGame(client, 2000);

    const run = await scoutGiver(gameId, giverId, {
      client,
      reply: async () => {
        throw new Error("MOCK reply boom");
      },
      generateIdeas: async () => threeIdeas()
    });

    expect(run.ideas).toHaveLength(3);
    expect(run.message).toContain("Three ideas under the budget, and jolly good ones.");
  });

  it("keeps suggest returning only the ideas", async () => {
    const client = new MemoryDatabaseClient();
    seedGame(client, 2000);

    const ideas = await suggest(gameId, giverId, {
      client,
      reply: async () => null,
      generateIdeas: async () => threeIdeas()
    });

    expect(ideas).toHaveLength(3);
    expect(ideas.every((idea) => idea.giver_id === giverId && idea.receiver_id === receiverId)).toBe(true);
  });
});
