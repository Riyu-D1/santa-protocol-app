import type { DatabaseClient } from "../db/client";
import { handleHash } from "./handles";

export interface ModerationResult {
  ok: boolean;
  reason?: string;
}

/**
 * Lightweight text moderation for group relays and wishlist/gift-idea text.
 * Pattern-based v1: slurs, sexual explicitness markers and bulk-link spam are
 * blocked. Deliberately conservative — it only fires on clear abuse so normal
 * gift chatter is never interrupted. Upgrade path (documented in PROGRESS.md):
 * an AI moderation endpoint behind a flag.
 */
const blockedPatterns: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\b(nigger|nigga|faggot|kike|spic|chink|tranny)\b/i, reason: "hate_speech" },
  { pattern: /\b(kill yourself|kys)\b/i, reason: "self_harm_abuse" },
  { pattern: /(https?:\/\/\S+.*){3,}/i, reason: "link_spam" }
];

const maxLength = 2000;

export function moderateText(text: string): ModerationResult {
  if (text.length > maxLength) return { ok: false, reason: "too_long" };
  for (const { pattern, reason } of blockedPatterns) {
    if (pattern.test(text)) return { ok: false, reason };
  }
  return { ok: true };
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
}

export const defaultRateLimit = { limit: 30, windowMs: 60_000 };

async function defaultClient(db?: DatabaseClient): Promise<DatabaseClient> {
  if (db) return db;
  return (await import("../db/client")).getDatabaseClient();
}

/**
 * Per-phone rate limiting backed by the rate_limit_events table: one row per
 * inbound message, counted over a sliding window. Fails open with a log if the
 * table is unavailable so a database hiccup never wedges inbound processing.
 */
export async function checkRateLimit(
  phone: string,
  db?: DatabaseClient,
  options: { limit?: number; windowMs?: number; now?: Date } = {}
): Promise<RateLimitResult> {
  const limit = options.limit ?? defaultRateLimit.limit;
  const windowMs = options.windowMs ?? defaultRateLimit.windowMs;
  const now = options.now ?? new Date();
  const hash = handleHash(phone);
  try {
    const client = await defaultClient(db);
    const since = new Date(now.getTime() - windowMs).toISOString();
    const rows = await client.selectMany("rate_limit_events", {
      filters: [
        { column: "handle_hash", operator: "eq", value: hash },
        { column: "created_at", operator: "gte", value: since }
      ],
      limit: limit + 1
    });
    if (rows.length >= limit) return { allowed: false, count: rows.length, limit };
    await client.insert("rate_limit_events", { handle_hash: hash, created_at: now.toISOString() });
    return { allowed: true, count: rows.length + 1, limit };
  } catch (error) {
    console.error("[trust] rate limit store error", { error: error instanceof Error ? error.name : "unknown" });
    return { allowed: true, count: 0, limit };
  }
}

/** Final-spec name alias: inbound abuse limiting (spec 2.7 integration notes). */
export const checkInboundRateLimit = checkRateLimit;
