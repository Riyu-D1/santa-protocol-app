import { randomUUID } from "node:crypto";
import type { DatabaseClient, DbFilter, SelectManyOptions } from "@/lib/db/client";

type RowData = Record<string, unknown>;

function uniqueViolation(): Error & { code: string } {
  return Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" });
}

function applyDefaults(table: string, row: RowData): RowData {
  const now = new Date().toISOString();
  const withIds: RowData = { ...row };
  withIds.id ??= randomUUID();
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
  if (table === "payments") {
    withIds.status ??= "requested";
    withIds.linq_payment_request_id ??= null;
    withIds.checkout_url ??= null;
    withIds.card_message_id ??= null;
    withIds.paid_at ??= null;
  }
  return withIds;
}

function matchesFilter(row: RowData, filter: DbFilter): boolean {
  const actual = row[filter.column];
  if (filter.operator === "eq") return actual === filter.value;
  if (filter.operator === "not_null") return actual !== null && actual !== undefined;
  if (typeof actual !== "string" && typeof actual !== "number") return false;
  if (typeof filter.value !== "string" && typeof filter.value !== "number") return false;
  if (filter.operator === "lt") return actual < filter.value;
  if (filter.operator === "lte") return actual <= filter.value;
  if (filter.operator === "gt") return actual > filter.value;
  return actual >= filter.value;
}

export class MemoryDatabaseClient implements DatabaseClient {
  private readonly tables = new Map<string, RowData[]>();

  private rows(table: string): RowData[] {
    const rows = this.tables.get(table) ?? [];
    this.tables.set(table, rows);
    return rows;
  }

  private assertUnique(table: string, candidate: RowData): void {
    const uniqueColumns: Record<string, string[]> = {
      games: ["code", "ref_code"],
      payments: ["linq_payment_request_id"]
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
    const matches = this.rows(table).filter((row) => (options.filters ?? []).every((filter) => matchesFilter(row, filter)));
    if (options.orderBy) {
      const { column, ascending = true } = options.orderBy;
      matches.sort((left, right) => {
        const result = String(left[column] ?? "").localeCompare(String(right[column] ?? ""));
        return ascending ? result : -result;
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
