import type { DatabaseClient } from "../db/client";
import { handleHash, handleLast4 } from "./handles";

async function defaultClient(db?: DatabaseClient): Promise<DatabaseClient> {
  if (db) return db;
  return (await import("../db/client")).getDatabaseClient();
}

async function safe<T>(call: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await call();
  } catch (error) {
    console.error("[trust] opt-out store error", { error: error instanceof Error ? error.name : "unknown" });
    return fallback;
  }
}

interface OptOutRow {
  handle_hash: string;
  lifted_at?: string | null;
}

async function readRow(handle: string, db?: DatabaseClient): Promise<OptOutRow | null> {
  const hash = handleHash(handle);
  return safe(async () => {
    const client = await defaultClient(db);
    return (await client.selectOneBy("opt_outs", "handle_hash", hash)) as OptOutRow | null;
  }, null);
}

/**
 * Global opt-out list (final spec 2.7), keyed by salted hash only — never raw
 * handles — so a STOPped number stays blocked even after all their other rows
 * are deleted. `lifted_at` is set when the number texts START.
 *
 * The production messaging outbox checks suppression again immediately before
 * every direct delivery through the MessagingStore port; these helpers remain
 * the typed fallback/admin path. Read failures fail open with a log so a
 * database fault never wedges the game loop; the durable outbox path is
 * test-covered separately.
 */
export async function isOptedOut(handle: string, db?: DatabaseClient): Promise<boolean> {
  const row = await readRow(handle, db);
  return row !== null && !row.lifted_at;
}

export async function filterOptedOut<T extends { handle: string }>(recipients: T[], db?: DatabaseClient): Promise<T[]> {
  const flags = await Promise.all(recipients.map((recipient) => isOptedOut(recipient.handle, db)));
  return recipients.filter((_, index) => !flags[index]);
}

export async function recordOptOut(handle: string, source: string, db?: DatabaseClient): Promise<void> {
  const hash = handleHash(handle);
  await safe(async () => {
    const client = await defaultClient(db);
    const existing = await client.selectOneBy("opt_outs", "handle_hash", hash);
    if (existing) {
      return client.updateByColumn("opt_outs", "handle_hash", hash, { lifted_at: null, source });
    }
    return client.insert("opt_outs", {
      handle_hash: hash,
      handle_last4: handleLast4(handle),
      source,
      lifted_at: null,
      created_at: new Date().toISOString()
    });
  }, null);
}

export async function liftOptOut(handle: string, db?: DatabaseClient): Promise<void> {
  const hash = handleHash(handle);
  await safe(async () => {
    const client = await defaultClient(db);
    return client.updateByColumn("opt_outs", "handle_hash", hash, { lifted_at: new Date().toISOString() });
  }, null);
}
