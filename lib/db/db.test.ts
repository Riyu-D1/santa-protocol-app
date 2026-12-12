import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { DatabaseClient, DbFilter, SelectManyOptions } from "./client";
import { games, randomGameCode } from "./games";
import { outbox } from "./outbox";
import { players } from "./players";
import { webhookEvents } from "./webhook-events";

type RowData = Record<string, unknown>;

function uniqueViolation(): Error & { code: string } {
  return Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" });
}

function applyDefaults(table: string, row: RowData): RowData {
  const now = new Date().toISOString();
  const withIds: RowData = { ...row };
  if (table !== "webhook_events") withIds.id ??= randomUUID();
  withIds.created_at ??= now;
  withIds.updated_at ??= now;

  if (table === "games") {
    withIds.state ??= "DRAFT";
    withIds.budget_minor ??= 0;
    withIds.currency ??= "usd";
    withIds.rules_json ??= {};
    withIds.is_demo ??= false;
    withIds.ref_code ??= randomUUID();
    withIds.organiser_player_id ??= null;
    withIds.exchange_date ??= null;
    withIds.join_deadline ??= null;
    withIds.group_chat_id ??= null;
    withIds.budget_poll_message_id ??= null;
    withIds.referred_by_game_id ??= null;
  }
  if (table === "players") {
    withIds.state ??= "JOINED";
    withIds.is_outside_user ??= true;
    withIds.dm_chat_id ??= null;
    withIds.consented_at ??= null;
  }
  if (table === "outbox") {
    withIds.not_before ??= now;
    withIds.status ??= "queued";
    withIds.attempts ??= 0;
  }
  if (table === "webhook_events") {
    withIds.received_at ??= now;
    withIds.status ??= "received";
    withIds.processed_at ??= null;
    withIds.payload_json ??= null;
    withIds.attempts ??= 0;
  }
  return withIds;
}

class MemoryDatabaseClient implements DatabaseClient {
  private readonly tables = new Map<string, RowData[]>();

  private rows(table: string): RowData[] {
    const rows = this.tables.get(table) ?? [];
    this.tables.set(table, rows);
    return rows;
  }

  private assertUnique(table: string, candidate: RowData): void {
    const uniqueColumns: Record<string, string[]> = {
      games: ["code", "ref_code"],
      webhook_events: ["event_id", "message_id"],
      outbox: ["idempotency_key"]
    };
    for (const column of uniqueColumns[table] ?? []) {
      const value = candidate[column];
      if (value === null || value === undefined) continue;
      if (this.rows(table).some((row) => row[column] === value)) throw uniqueViolation();
    }
  }

  async insert(table: string, values: object): Promise<unknown> {
    const row = applyDefaults(table, { ...values });
    this.assertUnique(table, row);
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
    const matches = this.rows(table).filter((row) =>
      (options.filters ?? []).every((filter) => matchesFilter(row, filter))
    );
    if (options.orderBy) {
      const { column, ascending = true } = options.orderBy;
      matches.sort((a, b) => {
        const left = String(a[column] ?? "");
        const right = String(b[column] ?? "");
        return (ascending ? 1 : -1) * left.localeCompare(right);
      });
    }
    return matches.slice(0, options.limit ?? matches.length).map((row) => structuredClone(row));
  }

  async updateById(table: string, id: string, patch: object): Promise<unknown | null> {
    return this.updateByColumn(table, "id", id, patch);
  }

  async updateByColumn(
    table: string,
    column: string,
    value: string | number | boolean,
    patch: object
  ): Promise<unknown | null> {
    const row = this.rows(table).find((candidate) => candidate[column] === value);
    if (!row) return null;
    Object.assign(row, patch, { updated_at: new Date().toISOString() });
    return structuredClone(row);
  }

  async count(table: string, filters: DbFilter[] = []): Promise<number> {
    return this.rows(table).filter((row) => filters.every((filter) => matchesFilter(row, filter))).length;
  }
}

function matchesFilter(row: RowData, filter: DbFilter): boolean {
  const actual = row[filter.column];
  const expected = filter.value;
  if (filter.operator === "eq") return actual === expected;
  if (filter.operator === "not_null") return actual !== null && actual !== undefined;
  if (typeof actual !== "string" && typeof actual !== "number") return false;
  if (typeof expected !== "string" && typeof expected !== "number") return false;
  if (filter.operator === "lt") return actual < expected;
  if (filter.operator === "lte") return actual <= expected;
  if (filter.operator === "gt") return actual > expected;
  return actual >= expected;
}

describe("[MOCK] database helpers", () => {
  it("round-trips a game and player through typed helpers", async () => {
    const client = new MemoryDatabaseClient();
    const game = await games.create({ code: "MOCK", name: "MOCK game" }, client);
    const player = await players.create(
      {
        game_id: game.id,
        handle: "+15550000000",
        display_name: "MOCK Player",
        joined_via: "manual"
      },
      client
    );

    const referred = await games.create(
      { code: "MOCKR", name: "MOCK referred game", referred_by_game_id: game.id },
      client
    );

    expect(game.ref_code).toBeTruthy();
    expect((await games.getById(game.id, client))?.code).toBe("MOCK");
    expect((await players.getByGameAndHandle(game.id, player.handle, client))?.id).toBe(player.id);
    expect((await games.listByState("DRAFT", client)).map((row) => row.id)).toContain(referred.id);
    expect((await games.listReferred(client)).map((row) => row.id)).toEqual([referred.id]);
  });

  it("retries unique game creation when a generated code collides", async () => {
    const client = new MemoryDatabaseClient();
    await games.create({ code: "TAKEN", name: "MOCK existing game" }, client);
    const codes = ["TAKEN", "FRESH"];
    const refs = ["ref-one", "ref-two"];

    const game = await games.createUnique(
      { name: "MOCK unique game", state: "OPEN" },
      client,
      {
        codeFactory: () => codes.shift() ?? "FRESH",
        refFactory: () => refs.shift() ?? "ref-two"
      }
    );

    expect(game.code).toBe("FRESH");
    expect(game.ref_code).toBe("ref-two");
    expect(await client.count("games")).toBe(2);
  });

  it("claims duplicate webhook events only once", async () => {
    const client = new MemoryDatabaseClient();
    const first = await webhookEvents.claim(
      { eventId: "mock-event-1", messageId: "mock-message-1", type: "message.received" },
      client
    );
    const second = await webhookEvents.claim(
      { eventId: "mock-event-2", messageId: "mock-message-1", type: "message.received" },
      client
    );

    expect(first.outcome).toBe("claimed");
    expect(second.outcome).toBe("duplicate");
    expect(await client.count("webhook_events")).toBe(1);
  });

  it("enqueues outbox messages idempotently", async () => {
    const client = new MemoryDatabaseClient();
    const game = await games.create({ code: "MOCK2", name: "MOCK outbox game" }, client);
    const input = {
      game_id: game.id,
      chat_id: "mock-chat",
      payload_json: { text: "MOCK message" },
      idempotency_key: "mock-idempotency-key"
    };

    const first = await outbox.enqueue(input, client);
    const second = await outbox.enqueue(input, client);

    expect(first.outcome).toBe("queued");
    expect(second.outcome).toBe("duplicate");
    expect(await outbox.listDue(new Date(), 30, client)).toHaveLength(1);
  });

  it("generates six-character game codes from a 32-character unambiguous alphabet", () => {
    for (let index = 0; index < 100; index += 1) {
      const code = randomGameCode();
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
      expect(code).not.toMatch(/[01OI]/);
    }
  });
});
