/**
 * Rate limit for the admin unlock form: 5 attempts per 15 minutes per IP.
 *
 * The durable counter lives in send_windows so separate serverless instances
 * share the same budget. IPs are stored only as salted hashes. If the database
 * is unavailable (notably local UI tests without Supabase), a per-instance
 * memory fallback still provides protection rather than disabling the limit.
 */

import { getDatabaseClient } from "@/lib/db/client";
import { createDatabaseMessagingStore } from "@/lib/messaging/store";
import { handleHash } from "@/lib/trust/handles";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return "unknown";
}

function windowStart(now: number): Date {
  return new Date(Math.floor(now / WINDOW_MS) * WINDOW_MS);
}

function keyFor(ip: string): string {
  return `admin-unlock:${handleHash(`admin-ip:${ip}`)}`;
}

function allowMemory(ip: string, now: number): boolean {
  const bucket = buckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= MAX_ATTEMPTS;
}

/** True when the attempt is allowed; false when the IP is over the limit. */
export async function allowUnlockAttempt(ip: string, now = Date.now()): Promise<boolean> {
  try {
    const db = getDatabaseClient();
    const store = createDatabaseMessagingStore(db);
    const count = await store.incrementWindow(`recipient:${keyFor(ip)}`, windowStart(now), MAX_ATTEMPTS);
    return count <= MAX_ATTEMPTS;
  } catch {
    return allowMemory(ip, now);
  }
}

/** Successful unlocks reset the budget so operators are never locked out by typos then a correct try. */
export async function resetUnlockAttempts(ip: string, now = Date.now()): Promise<void> {
  buckets.delete(ip);
  try {
    const db = getDatabaseClient();
    await db.deleteWhere?.("send_windows", [
      { column: "scope", operator: "eq", value: "recipient" },
      { column: "key", operator: "eq", value: keyFor(ip) },
      { column: "window_start", operator: "eq", value: windowStart(now).toISOString() }
    ]);
  } catch {
    // The memory fallback has already been cleared; a stale durable bucket is
    // safer than weakening the login limit because cleanup failed.
  }
}

/** Visible for tests and local diagnostics. */
export function unlockAttemptsRemaining(ip: string, now = Date.now()): number {
  const bucket = buckets.get(ip);
  if (!bucket || bucket.resetAt <= now) return MAX_ATTEMPTS;
  return Math.max(0, MAX_ATTEMPTS - bucket.count);
}

/**
 * Origin check for admin form POSTs: when an Origin header is present its host
 * must match the deployment host. Absent Origin (same-site form posts in some
 * browsers always send it; curl does not) is only acceptable because the
 * session cookie itself is required for every mutating intent.
 */
export function originAllowed(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const host = request.headers.get("x-forwarded-host") ?? new URL(request.url).host;
    return originHost === host;
  } catch {
    return false;
  }
}
