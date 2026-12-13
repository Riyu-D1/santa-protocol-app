import type { DatabaseClient, DbFilter, SelectManyOptions } from "../../db/client";

interface Row {
  [key: string]: unknown;
}

function matches(row: Row, filters: DbFilter[] = []): boolean {
  return filters.every((filter) => {
    const value = row[filter.column];
    switch (filter.operator) {
      case "eq":
        return value === filter.value;
      case "lt":
        return typeof value === "string" && typeof filter.value === "string" ? value < filter.value : Number(value) < Number(filter.value);
      case "lte":
        return typeof value === "string" && typeof filter.value === "string" ? value <= filter.value : Number(value) <= Number(filter.value);
      case "gt":
        return typeof value === "string" && typeof filter.value === "string" ? value > filter.value : Number(value) > Number(filter.value);
      case "gte":
        return typeof value === "string" && typeof filter.value === "string" ? value >= filter.value : Number(value) >= Number(filter.value);
      case "not_null":
        return value !== null && value !== undefined;
      default:
        return false;
    }
  });
}

/** Generic in-memory DatabaseClient for trust-module unit tests. */
export function createFakeDb(seed: Record<string, Row[]> = {}): DatabaseClient & { tables: Map<string, Row[]> } {
  const tables = new Map<string, Row[]>();
  for (const [table, rows] of Object.entries(seed)) tables.set(table, rows.map((row) => ({ ...row })));
  let counter = 0;

  const rowsOf = (table: string): Row[] => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table) as Row[];
  };

  return {
    tables,
    async insert(table, values) {
      const row = { id: `fake-${++counter}`, ...(values as Row) };
      rowsOf(table).push(row);
      return row;
    },
    async insertMany(table, valuesList) {
      return Promise.all(valuesList.map((values) => this.insert(table, values)));
    },
    async selectById(table, id) {
      return rowsOf(table).find((row) => row.id === id) ?? null;
    },
    async selectOneBy(table, column, value) {
      return rowsOf(table).find((row) => row[column] === value) ?? null;
    },
    async selectMany(table, options: SelectManyOptions = {}) {
      let result = rowsOf(table).filter((row) => matches(row, options.filters));
      if (options.orderBy) {
        const { column, ascending = true } = options.orderBy;
        result = [...result].sort((a, b) => {
          const av = String(a[column] ?? "");
          const bv = String(b[column] ?? "");
          return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      if (options.limit) result = result.slice(0, options.limit);
      return result;
    },
    async updateById(table, id, patch) {
      const row = rowsOf(table).find((candidate) => candidate.id === id);
      if (!row) return null;
      Object.assign(row, patch);
      return row;
    },
    async updateByColumn(table, column, value, patch) {
      const row = rowsOf(table).find((candidate) => candidate[column] === value);
      if (!row) return null;
      Object.assign(row, patch);
      return row;
    },
    async count(table, filters = []) {
      return rowsOf(table).filter((row) => matches(row, filters)).length;
    }
  };
}
