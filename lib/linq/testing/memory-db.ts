import { randomUUID } from "node:crypto";
import type { DatabaseClient, DbFilter, SelectManyOptions } from "../../db";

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
    withIds.ref_code ??= randomUUID().replaceAll("-", "");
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
    withIds.message_id ??= null;
    withIds.payload_json ??= null;
    withIds.attempts ??= 0;
  }
  if (table === "jobs") {
    withIds.run_at ??= now;
    withIds.status ??= "queued";
    withIds.attempts ??= 0;
    withIds.max_attempts ??= 8;
    withIds.last_error ??= null;
    withIds.payload_json ??= {};
  }
  if (table === "assignments") withIds.drawn_at ??= now;
  if (table === "payments") {
    withIds.status ??= "requested";
    withIds.linq_payment_request_id ??= null;
    withIds.checkout_url ??= null;
    withIds.card_message_id ??= null;
    withIds.paid_at ??= null;
  }
  if (table === "messages") {
    withIds.player_id ??= null;
    withIds.linq_message_id ??= null;
    withIds.guardian_verdict ??= "na";
  }
  if (table === "polls") withIds.result_option_id ??= null;
  if (table === "wishes") {
    withIds.notes ??= null;
    withIds.raw_ref ??= null;
    withIds.vision_summary ??= null;
  }
  return withIds;
}

function matchesFilter(row: RowData, filter: DbFilter): boolean {
  const actual = row[filter.column];
  const expected = filter.value;
  if (filter.operator === "eq") return actual === expected;
  if (filter.operator === "not_null") return actual !== null && actual !== undefined;
  if (filter.operator === "is_null") return actual === null || actual === undefined;
  if (typeof actual !== "string" && typeof actual !== "number") return false;
  if (typeof expected !== "string" && typeof expected !== "number") return false;
  if (filter.operator === "lt") return actual < expected;
  if (filter.operator === "lte") return actual <= expected;
  if (filter.operator === "gt") return actual > expected;
  return actual >= expected;
}

export class MockMemoryDatabaseClient implements DatabaseClient {
  private readonly tables = new Map<string, RowData[]>();

  rows(table: string): RowData[] {
    const rows = this.tables.get(table) ?? [];
    this.tables.set(table, rows);
    return rows;
  }

  private assertUnique(table: string, candidate: RowData): void {
    const uniqueColumns: Record<string, string[]> = {
      games: ["code", "ref_code"],
      players: ["game_id+handle"],
      webhook_events: ["event_id", "message_id"],
      outbox: ["idempotency_key"],
      jobs: ["idempotency_key"],
      polls: ["game_id+purpose"],
      payments: ["linq_payment_request_id"]
    };
    for (const column of uniqueColumns[table] ?? []) {
      if (column === "game_id+handle") {
        if (this.rows(table).some((row) => row.game_id === candidate.game_id && row.handle === candidate.handle)) {
          throw uniqueViolation();
        }
        continue;
      }
      if (column === "game_id+purpose") {
        if (this.rows(table).some((row) => row.game_id === candidate.game_id && row.purpose === candidate.purpose)) {
          throw uniqueViolation();
        }
        continue;
      }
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
    const row = this.rows(table).find((candidate) => candidate.id === id);
    return row ? structuredClone(row) : null;
  }

  async selectOneBy(table: string, column: string, value: string | number | boolean): Promise<unknown | null> {
    const row = this.rows(table).find((candidate) => candidate[column] === value);
    return row ? structuredClone(row) : null;
  }

  async selectMany(table: string, options: SelectManyOptions = {}): Promise<unknown[]> {
    const matches = this.rows(table).filter((row) => (options.filters ?? []).every((filter) => matchesFilter(row, filter)));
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

  async updateWhere(table: string, patch: object, filters: DbFilter[]): Promise<number> {
    const matches = this.rows(table).filter((row) => filters.every((filter) => matchesFilter(row, filter)));
    for (const row of matches) {
      Object.assign(row, patch, { updated_at: new Date().toISOString() });
    }
    return matches.length;
  }

  async count(table: string, filters: DbFilter[] = []): Promise<number> {
    return this.rows(table).filter((row) => filters.every((filter) => matchesFilter(row, filter))).length;
  }
}
