import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { requireEnv } from "../config/env";

export type DbFilterOperator = "eq" | "lt" | "lte" | "gt" | "gte" | "not_null" | "is_null";

export interface DbFilter {
  column: string;
  operator: DbFilterOperator;
  value: string | number | boolean | null;
}

export interface SelectManyOptions {
  filters?: DbFilter[];
  orderBy?: {
    column: string;
    ascending?: boolean;
  };
  limit?: number;
}

export interface DatabaseClient {
  insert(table: string, values: object): Promise<unknown>;
  insertMany(table: string, values: object[]): Promise<unknown[]>;
  selectById(table: string, id: string): Promise<unknown | null>;
  selectOneBy(table: string, column: string, value: string | number | boolean): Promise<unknown | null>;
  selectMany(table: string, options?: SelectManyOptions): Promise<unknown[]>;
  updateById(table: string, id: string, patch: object): Promise<unknown | null>;
  updateByColumn(
    table: string,
    column: string,
    value: string | number | boolean,
    patch: object
  ): Promise<unknown | null>;
  /**
   * Compare-and-set update: applies the patch only to rows matching every filter
   * and returns the number of rows updated. Two concurrent writers cannot both
   * succeed when the filters include the pre-state, which is how cross-instance
   * state machine transitions and job claims stay safe without advisory locks.
   * Optional because some in-memory test clients predate it; use casUpdate()
   * which emulates it for those.
   */
  updateWhere?(table: string, patch: object, filters: DbFilter[]): Promise<number>;
  count(table: string, filters?: DbFilter[]): Promise<number>;
}

interface FilterExecutor {
  is(column: string, value: unknown): FilterExecutor;
  eq(column: string, value: unknown): FilterExecutor;
  lt(column: string, value: unknown): FilterExecutor;
  lte(column: string, value: unknown): FilterExecutor;
  gt(column: string, value: unknown): FilterExecutor;
  gte(column: string, value: unknown): FilterExecutor;
  not(column: string, operator: string, value: unknown): FilterExecutor;
}

function applyFilters<Query>(query: Query, filters: DbFilter[] = []): Query {
  let next = query as unknown as FilterExecutor;

  for (const filter of filters) {
    next =
      filter.operator === "not_null"
        ? next.not(filter.column, "is", null)
        : filter.operator === "is_null"
          ? next.is(filter.column, null)
          : next[filter.operator](filter.column, filter.value);
  }

  return next as unknown as Query;
}

export class SupabaseDatabaseClient implements DatabaseClient {
  constructor(private readonly supabase: SupabaseClient) {}

  async insert(table: string, values: object): Promise<unknown> {
    const { data, error } = await this.supabase.from(table).insert(values).select().single();
    if (error) throw error;
    return data;
  }

  async insertMany(table: string, values: object[]): Promise<unknown[]> {
    if (values.length === 0) return [];
    const { data, error } = await this.supabase.from(table).insert(values).select();
    if (error) throw error;
    return data ?? [];
  }

  async selectById(table: string, id: string): Promise<unknown | null> {
    const { data, error } = await this.supabase.from(table).select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    return data;
  }

  async selectOneBy(
    table: string,
    column: string,
    value: string | number | boolean
  ): Promise<unknown | null> {
    const { data, error } = await this.supabase.from(table).select("*").eq(column, value).maybeSingle();
    if (error) throw error;
    return data;
  }

  async selectMany(table: string, options: SelectManyOptions = {}): Promise<unknown[]> {
    let query = this.supabase.from(table).select("*");
    query = applyFilters(query, options.filters);
    if (options.orderBy) {
      query = query.order(options.orderBy.column, { ascending: options.orderBy.ascending ?? true });
    }
    if (options.limit !== undefined) {
      query = query.limit(options.limit);
    }
    const { data, error } = await query;
    if (error) throw error;
    return data ?? [];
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
    const { data, error } = await this.supabase
      .from(table)
      .update(patch)
      .eq(column, value)
      .select()
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async updateWhere(table: string, patch: object, filters: DbFilter[]): Promise<number> {
    let query = this.supabase.from(table).update(patch);
    query = applyFilters(query, filters);
    const { data, error } = await query.select("id");
    if (error) throw error;
    return Array.isArray(data) ? data.length : 0;
  }

  async count(table: string, filters: DbFilter[] = []): Promise<number> {
    let query = this.supabase.from(table).select("*", { count: "exact", head: true });
    query = applyFilters(query, filters);
    const { count, error } = await query;
    if (error) throw error;
    return count ?? 0;
  }
}

export function createServiceDatabaseClient(): DatabaseClient {
  const env = requireEnv(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]);
  const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });
  return new SupabaseDatabaseClient(supabase);
}

let cachedClient: DatabaseClient | undefined;

export function getDatabaseClient(): DatabaseClient {
  cachedClient ??= createServiceDatabaseClient();
  return cachedClient;
}
