import type { DatabaseClient } from "../db/client";
import { hashPhone, last4 } from "./phone-crypto";

async function defaultClient(db?: DatabaseClient): Promise<DatabaseClient> {
  if (db) return db;
  return (await import("../db/client")).getDatabaseClient();
}

async function safe<T>(call: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await call();
  } catch (error) {
    console.error("[trust] suppression store error", { error: error instanceof Error ? error.name : "unknown" });
    return fallback;
  }
}

async function readRow(phone: string, db?: DatabaseClient): Promise<{ removed_at?: string | null } | null> {
  const hash = hashPhone(phone);
  return safe(async () => {
    const client = await defaultClient(db);
    return (await client.selectOneBy("suppression_list", "handle_hash", hash)) as { removed_at?: string | null } | null;
  }, null);
}

/**
 * Global suppression list. Stores only keyed hashes + last 4 digits, never raw
 * phone numbers. A row with `removed_at` set means the person texted START and
 * opted back in. Read failures fail open with a log so a database hiccup does
 * not wedge the game loop (documented in PROGRESS.md).
 */
export async function isSuppressed(phone: string, db?: DatabaseClient): Promise<boolean> {
  const row = await readRow(phone, db);
  return row !== null && !row.removed_at;
}

export async function filterSuppressed<T extends { handle: string }>(recipients: T[], db?: DatabaseClient): Promise<T[]> {
  const flags = await Promise.all(recipients.map((recipient) => isSuppressed(recipient.handle, db)));
  return recipients.filter((_, index) => !flags[index]);
}

export async function addSuppression(phone: string, reason: string, db?: DatabaseClient): Promise<void> {
  const hash = hashPhone(phone);
  await safe(async () => {
    const client = await defaultClient(db);
    const existing = await client.selectOneBy("suppression_list", "handle_hash", hash);
    if (existing) {
      return client.updateByColumn("suppression_list", "handle_hash", hash, { removed_at: null, reason });
    }
    return client.insert("suppression_list", {
      handle_hash: hash,
      handle_last4: last4(phone),
      reason,
      removed_at: null,
      created_at: new Date().toISOString()
    });
  }, null);
}

export async function removeSuppression(phone: string, db?: DatabaseClient): Promise<void> {
  const hash = hashPhone(phone);
  await safe(async () => {
    const client = await defaultClient(db);
    return client.updateByColumn("suppression_list", "handle_hash", hash, { removed_at: new Date().toISOString() });
  }, null);
}
