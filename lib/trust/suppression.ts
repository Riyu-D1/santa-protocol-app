import type { DatabaseClient } from "../db/client";
import { filterOptedOut, isOptedOut, liftOptOut, recordOptOut } from "./opt-outs";

/**
 * Backwards-compatible names for the global opt-out list. The store is the
 * spec-2.7 `opt_outs` table keyed by salted hash (see opt-outs.ts); these
 * aliases keep callers written against the original suppression API working
 * unchanged.
 */
export async function isSuppressed(phone: string, db?: DatabaseClient): Promise<boolean> {
  return isOptedOut(phone, db);
}

export async function filterSuppressed<T extends { handle: string }>(recipients: T[], db?: DatabaseClient): Promise<T[]> {
  return filterOptedOut(recipients, db);
}

export async function addSuppression(phone: string, reason: string, db?: DatabaseClient): Promise<void> {
  return recordOptOut(phone, reason, db);
}

export async function removeSuppression(phone: string, db?: DatabaseClient): Promise<void> {
  return liftOptOut(phone, db);
}
