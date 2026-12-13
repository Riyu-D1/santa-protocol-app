import { getDatabaseClient, type DatabaseClient, type DbFilter } from "./client";

/**
 * Compare-and-set update helper. Uses the client's atomic updateWhere when it
 * exists (the Supabase client always does). Older in-memory test clients that
 * predate updateWhere get a read-check-write emulation, which is safe there
 * because those tests are single-threaded.
 */
export async function casUpdate(
  table: string,
  patch: object,
  filters: DbFilter[],
  client?: DatabaseClient
): Promise<number> {
  const db = client ?? getDatabaseClient();
  if (db.updateWhere) return db.updateWhere(table, patch, filters);
  const rows = await db.selectMany(table, { filters });
  for (const row of rows) {
    const id = (row as { id?: string }).id;
    if (id) await db.updateById(table, id, patch);
  }
  return rows.length;
}
