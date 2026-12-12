import type { DatabaseClient, DbFilter, SelectManyOptions } from "./client";

export class FakeDatabaseClient implements DatabaseClient {
  private readonly tables = new Map<string, Record<string, unknown>[]>();

  constructor(seed: Record<string, object[]> = {}) {
    for (const [table, rows] of Object.entries(seed)) {
      this.tables.set(table, rows.map((row) => ({ ...row })));
    }
  }

  private rows(table: string): Record<string, unknown>[] {
    const rows = this.tables.get(table);
    if (rows) return rows;
    const created: Record<string, unknown>[] = [];
    this.tables.set(table, created);
    return created;
  }

  async insert(table: string, values: object): Promise<unknown> {
    const row = { ...(values as Record<string, unknown>) };
    this.assertUnique(table, row);
    this.rows(table).push(row);
    return { ...row };
  }

  async insertMany(table: string, values: object[]): Promise<unknown[]> {
    const inserted: Record<string, unknown>[] = [];
    for (const value of values) {
      const row = { ...(value as Record<string, unknown>) };
      this.assertUnique(table, row, [...this.rows(table), ...inserted]);
      inserted.push(row);
    }
    this.rows(table).push(...inserted);
    return inserted.map((row) => ({ ...row }));
  }

  async selectById(table: string, id: string): Promise<unknown | null> {
    return this.rows(table).find((row) => row.id === id) ?? null;
  }

  async selectOneBy(table: string, column: string, value: string | number | boolean): Promise<unknown | null> {
    return this.rows(table).find((row) => row[column] === value) ?? null;
  }

  async selectMany(table: string, options: SelectManyOptions = {}): Promise<unknown[]> {
    let rows = this.rows(table).filter((row) => matches(row, options.filters ?? []));
    if (options.orderBy) {
      const { column, ascending = true } = options.orderBy;
      rows = [...rows].sort((a, b) => compare(a[column], b[column]) * (ascending ? 1 : -1));
    }
    return rows.slice(0, options.limit).map((row) => ({ ...row }));
  }

  async updateById(table: string, id: string, patch: object): Promise<unknown | null> {
    const rows = this.rows(table);
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) return null;
    const next = { ...rows[index], ...(patch as Record<string, unknown>) };
    this.assertUnique(table, next, rows, index);
    rows[index] = next;
    return { ...next };
  }

  async updateByColumn(table: string, column: string, value: string | number | boolean, patch: object): Promise<unknown | null> {
    const row = this.rows(table).find((candidate) => candidate[column] === value);
    return row?.id === undefined ? null : this.updateById(table, String(row.id), patch);
  }

  async updateWhere(table: string, patch: object, filters: DbFilter[]): Promise<number> {
    const rows = this.rows(table);
    const indexes = rows.flatMap((row, index) => (matches(row, filters) ? [index] : []));
    const nextRows = rows.map((row, index) => indexes.includes(index) ? { ...row, ...(patch as Record<string, unknown>) } : row);
    for (const index of indexes) this.assertUnique(table, nextRows[index], nextRows, index);
    indexes.forEach((index) => { rows[index] = nextRows[index]; });
    return indexes.length;
  }

  async claimWhere(table: string, patch: object, filters: DbFilter[]): Promise<number> {
    return this.updateWhere(table, patch, filters);
  }

  async count(table: string, filters: DbFilter[] = []): Promise<number> {
    return this.rows(table).filter((row) => matches(row, filters)).length;
  }

  async rpc(): Promise<unknown> {
    throw new Error("FakeDatabaseClient does not execute SQL RPCs");
  }

  private assertUnique(table: string, row: Record<string, unknown>, rows = this.rows(table), exclude = -1): void {
    const keys: string[][] = uniqueKeys[table] ?? [];
    for (const key of keys) {
      if (key.some((column) => row[column] === undefined || row[column] === null)) continue;
      if (rows.some((candidate, index) => index !== exclude && key.every((column) => candidate[column] === row[column]))) {
        throw { code: "23505", message: `duplicate key on ${table}(${key.join(",")})` };
      }
    }
  }
}

const uniqueKeys: Record<string, string[][]> = {
  games: [["id"], ["code"], ["ref_code"]],
  players: [["id"], ["game_id", "handle"]],
  assignments: [["id"], ["game_id", "giver_id"], ["game_id", "receiver_id"]],
  outbox: [["id"], ["idempotency_key"]],
  inbound_jobs: [["id"], ["dedupe_key"]],
  scheduled_tasks: [["id"], ["dedupe_key"]],
  opt_outs: [["handle_hash"]],
  send_windows: [["id"], ["scope", "key", "window_start"]]
};

function matches(row: Record<string, unknown>, filters: DbFilter[]): boolean {
  return filters.every(({ column, operator, value }) => {
    const actual = row[column];
    switch (operator) {
      case "eq": return actual === value;
      case "neq": return actual !== value;
      case "lt": return actual !== null && actual !== undefined && value !== null && actual < value;
      case "lte": return actual !== null && actual !== undefined && value !== null && actual <= value;
      case "gt": return actual !== null && actual !== undefined && value !== null && actual > value;
      case "gte": return actual !== null && actual !== undefined && value !== null && actual >= value;
      case "not_null": return actual !== null && actual !== undefined;
      case "is_null": return actual === null || actual === undefined;
      case "in": return Array.isArray(value) && value.includes(actual as string | number);
    }
  });
}

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  return a === undefined || a === null ? -1 : b === undefined || b === null ? 1 : a < b ? -1 : 1;
}
