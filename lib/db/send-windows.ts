import { sendWindowSchema, type SendWindow } from "../types/database";
import { getDatabaseClient, type DatabaseClient } from "./client";
import { isUniqueViolation } from "./errors";

/**
 * Provider send-window pacing. The (scope, key, window_start) triple is
 * unique, so concurrent instances race to INSERT the window row and exactly
 * one wins; the losers then increment conditionally. Counting is best-effort
 * pacing for provider rate limits, not a correctness boundary.
 */

function windowStartIso(now: Date, windowSeconds: number): string {
  const ms = Math.floor(now.getTime() / (windowSeconds * 1000)) * windowSeconds * 1000;
  return new Date(ms).toISOString();
}

async function recordSend(
  scope: string,
  key: string,
  now: Date = new Date(),
  windowSeconds = 60,
  client?: DatabaseClient
): Promise<SendWindow> {
  const db = client ?? getDatabaseClient();
  const start = windowStartIso(now, windowSeconds);
  try {
    const inserted = await db.insert("send_windows", {
      scope,
      key,
      window_start: start,
      count: 1
    });
    return sendWindowSchema.parse(inserted);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
  const rows = await db.selectMany("send_windows", {
    filters: [
      { column: "scope", operator: "eq", value: scope },
      { column: "key", operator: "eq", value: key },
      { column: "window_start", operator: "eq", value: start }
    ]
  });
  const row = rows[0] as { id: string; count: number } | undefined;
  if (!row) throw new Error("send window row missing after unique race");
  const updated = await db.updateById("send_windows", row.id, { count: row.count + 1 });
  return sendWindowSchema.parse(updated);
}

async function countInWindow(
  scope: string,
  key: string,
  now: Date = new Date(),
  windowSeconds = 60,
  client?: DatabaseClient
): Promise<number> {
  const db = client ?? getDatabaseClient();
  const rows = await db.selectMany("send_windows", {
    filters: [
      { column: "scope", operator: "eq", value: scope },
      { column: "key", operator: "eq", value: key },
      { column: "window_start", operator: "eq", value: windowStartIso(now, windowSeconds) }
    ]
  });
  return (rows as { count?: number }[]).reduce((sum, row) => sum + (row.count ?? 0), 0);
}

export const sendWindows = { recordSend, countInWindow };
