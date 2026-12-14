import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { requireEnv } from "../config/env";
import { MockMemoryDatabaseClient } from "./fake";

export type DbFilterOperator = "eq" | "lt" | "lte" | "gt" | "gte" | "not_null";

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
  count(table: string, filters?: DbFilter[]): Promise<number>;
}

interface FilterExecutor {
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

  async count(table: string, filters: DbFilter[] = []): Promise<number> {
    let query = this.supabase.from(table).select("*", { count: "exact", head: true });
    query = applyFilters(query, filters);
    const { count, error } = await query;
    if (error) throw error;
    return count ?? 0;
  }
}

export type DatabaseBackend = "fake" | "supabase";

/**
 * The fake in-memory backend is for local development, DEMO mode and tests
 * only. It is used when DATABASE_CLIENT=fake is set explicitly, or — as a
 * safe local default — when Supabase credentials are missing outside
 * production. Production never falls back implicitly: with no credentials it
 * fails closed, and DATABASE_CLIENT=fake must be a deliberate choice.
 */
export function databaseBackend(source: Record<string, string | undefined> = process.env): DatabaseBackend {
  // A deployed Vercel environment can never select the fake backend, even if
  // DATABASE_CLIENT=fake is set there by mistake: fall through to Supabase,
  // which fails closed when its credentials are missing. Local production
  // builds (`next start` on a dev machine, e.g. the e2e server) have no
  // VERCEL marker and can still opt in deliberately.
  if (source.DATABASE_CLIENT === "fake" && !source.VERCEL) return "fake";
  if (source.DATABASE_CLIENT === "supabase") return "supabase";
  const hasSupabase = Boolean(source.SUPABASE_URL && source.SUPABASE_SERVICE_ROLE_KEY);
  if (!hasSupabase && source.NODE_ENV === "development") return "fake";
  return "supabase";
}

export function createServiceDatabaseClient(): DatabaseClient {
  if (databaseBackend() === "fake") {
    return new MockMemoryDatabaseClient();
  }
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

type DatabaseGlobal = typeof globalThis & { __santaFakeDatabaseClient?: DatabaseClient };

/**
 * Next.js dev bundles route/module graphs separately, so a module-local fake
 * database loses writes when a second route reads them. The fake backend is
 * local-only DEMO state, so share exactly one instance across the whole
 * server process. Supabase stays module-cached because the network client is
 * already shared infrastructure.
 */
export function getDatabaseClient(): DatabaseClient {
  if (databaseBackend() === "fake") {
    const globalDb = globalThis as DatabaseGlobal;
    globalDb.__santaFakeDatabaseClient ??= new MockMemoryDatabaseClient();
    return globalDb.__santaFakeDatabaseClient;
  }
  cachedClient ??= createServiceDatabaseClient();
  return cachedClient;
}
