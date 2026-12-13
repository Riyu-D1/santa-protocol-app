import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { e2ePublicSeed } from "./e2e-public-fixture";
import { FakeDatabaseClient } from "./fake";
import { requireEnv } from "../config/env";

export type DbFilterOperator = "eq" | "lt" | "lte" | "gt" | "gte" | "not_null" | "is_null" | "neq" | "in";

export interface DbFilter {
  column: string;
  operator: DbFilterOperator;
  value: string | number | boolean | null | Array<string | number>;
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
   * Compare-and-set update: applies the patch only to rows matching every
   * filter and returns the number of rows updated. This is the conditional
   * update primitive behind state transitions (`WHERE id=? AND state=?`) and
   * optimistic concurrency (`AND version=?`), so two concurrent writers can
   * never both commit the same transition. Optional on the interface because
   * some legacy in-memory test clients predate it; the production client and
   * the FakeDatabaseClient always implement it, and casUpdate() emulates it
   * for single-threaded test clients.
   */
  updateWhere?(table: string, patch: object, filters: DbFilter[]): Promise<number>;
  /** Delete rows matching every filter. Used only for engine-owned replacement state. */
  deleteWhere?(table: string, filters: DbFilter[]): Promise<number>;
  /** Call a Postgres RPC function (e.g. acquire_game_lock, run_retention). */
  rpc?(fn: string, args?: Record<string, unknown>): Promise<unknown>;
  count(table: string, filters?: DbFilter[]): Promise<number>;
}

interface FilterExecutor {
  is(column: string, value: unknown): FilterExecutor;
  eq(column: string, value: unknown): FilterExecutor;
  lt(column: string, value: unknown): FilterExecutor;
  lte(column: string, value: unknown): FilterExecutor;
  gt(column: string, value: unknown): FilterExecutor;
  gte(column: string, value: unknown): FilterExecutor;
  neq(column: string, value: unknown): FilterExecutor;
  is(column: string, value: unknown): FilterExecutor;
  in(column: string, values: unknown[]): FilterExecutor;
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
          : filter.operator === "neq"
            ? next.neq(filter.column, filter.value)
            : filter.operator === "in"
              ? next.in(filter.column, Array.isArray(filter.value) ? filter.value : [filter.value])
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

  async deleteWhere(table: string, filters: DbFilter[]): Promise<number> {
    let query = this.supabase.from(table).delete();
    query = applyFilters(query, filters);
    const { data, error } = await query.select("id");
    if (error) throw error;
    return Array.isArray(data) ? data.length : 0;
  }

  async rpc(fn: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const { data, error } = await this.supabase.rpc(fn, args);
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

export function createServiceDatabaseClient(): DatabaseClient {
  // Explicit local/test backend. This is never implicit: production and normal
  // development use Supabase unless DATABASE_CLIENT=fake is deliberately set.
  if (process.env.DATABASE_CLIENT === "fake") {
    return new FakeDatabaseClient(process.env.E2E_SEED_PUBLIC_GAME === "true" ? e2ePublicSeed() : {});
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
 * Next.js dev bundles route/module graphs separately. A module-local fake
 * database therefore looks coherent inside one route but loses writes when a
 * second route reads them. The explicit fake backend is local-only test/demo
 * state, so share exactly one instance across the whole development server
 * process. Supabase remains module-cached because the network client itself is
 * already shared infrastructure.
 */
export function getDatabaseClient(): DatabaseClient {
  if (process.env.DATABASE_CLIENT === "fake") {
    const globalDb = globalThis as DatabaseGlobal;
    globalDb.__santaFakeDatabaseClient ??= createServiceDatabaseClient();
    return globalDb.__santaFakeDatabaseClient;
  }
  cachedClient ??= createServiceDatabaseClient();
  return cachedClient;
}

/**
 * Atomic job-style claim helper: flips rows matching `filters` in one
 * conditional update and returns how many were claimed. Exactly one of any
 * number of concurrent claimants wins a given row, which is the
 * `FOR UPDATE SKIP LOCKED` equivalent available through PostgREST. Falls back
 * to casUpdate's emulation for legacy single-threaded test clients.
 */
export async function claimRows(
  db: DatabaseClient,
  table: string,
  patch: object,
  filters: DbFilter[]
): Promise<number> {
  const { casUpdate } = await import("./cas");
  return casUpdate(table, patch, filters, db);
}
