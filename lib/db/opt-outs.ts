import { createHash } from "node:crypto";
import { optOutSchema, type OptOut } from "../types/database";
import { getDatabaseClient, type DatabaseClient } from "./client";

/**
 * STOP/do-not-contact list. Rows are keyed by a salted SHA-256 of the
 * normalised handle so the plaintext handle of an opted-out person is never
 * stored — deleting the salt makes even the hashes useless.
 */
export function hashHandle(handle: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${handle}`).digest("hex");
}

async function isOptedOut(handleHash: string, client?: DatabaseClient): Promise<boolean> {
  const db = client ?? getDatabaseClient();
  const row = await db.selectOneBy("opt_outs", "handle_hash", handleHash);
  if (!row) return false;
  return (row as { reenabled_at: string | null }).reenabled_at === null;
}

async function optOut(handleHash: string, client?: DatabaseClient): Promise<OptOut> {
  const db = client ?? getDatabaseClient();
  const existing = await db.selectOneBy("opt_outs", "handle_hash", handleHash);
  if (existing) {
    const parsed = optOutSchema.parse(existing);
    if (parsed.reenabled_at !== null) {
      const updated = await db.updateByColumn("opt_outs", "handle_hash", handleHash, {
        reenabled_at: null,
        opted_out_at: new Date().toISOString()
      });
      return optOutSchema.parse(updated);
    }
    return parsed;
  }
  const inserted = await db.insert("opt_outs", {
    handle_hash: handleHash,
    opted_out_at: new Date().toISOString(),
    reenabled_at: null
  });
  return optOutSchema.parse(inserted);
}

async function optIn(handleHash: string, client?: DatabaseClient): Promise<void> {
  const db = client ?? getDatabaseClient();
  await db.updateByColumn("opt_outs", "handle_hash", handleHash, {
    reenabled_at: new Date().toISOString()
  });
}

export const optOuts = { isOptedOut, optOut, optIn, hashHandle };
