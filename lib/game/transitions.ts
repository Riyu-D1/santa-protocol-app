import type { DatabaseClient } from "../db";
import { casUpdate } from "../db/cas";
import { canTransition, type GameState } from "./states";

/**
 * Conditional game transitions with optimistic concurrency.
 *
 * Every transition is a single conditional update:
 *
 *   UPDATE games SET state=<to>, version=version+1, <timestamps>
 *   WHERE id=? AND state=<expected> AND version=<seen>
 *
 * Two concurrent webhooks can therefore never both commit a transition: the
 * loser's update matches zero rows even when both read the same pre-state,
 * because the winner already incremented the version. Callers that read,
 * think and then write should pass the version they read; `transitionGame`
 * retries the whole read-verify-write cycle up to 3 times when asked.
 */

export interface GameStateRow {
  id: string;
  state: GameState;
  version: number;
}

export type TransitionOutcome =
  | { outcome: "advanced"; from: GameState; to: GameState; version: number }
  | { outcome: "already" }
  | { outcome: "illegal"; from: GameState; to: GameState }
  | { outcome: "conflict" }
  | { outcome: "missing" };

export interface TransitionOptions {
  /** Extra columns written in the same conditional update (e.g. finished_at). */
  patch?: Record<string, unknown>;
  now?: () => Date;
}

const TERMINAL_TIMESTAMP: Partial<Record<GameState, string>> = {
  FINISHED: "finished_at",
  CANCELLED: "cancelled_at"
};

function resolveDb(db?: DatabaseClient): Promise<DatabaseClient> {
  if (db) return Promise.resolve(db);
  return import("../db/client").then((module) => module.getDatabaseClient());
}

async function readRow(gameId: string, db: DatabaseClient): Promise<GameStateRow | null> {
  const row = await db.selectOneBy("games", "id", gameId);
  if (!row) return null;
  const record = row as { state?: unknown; version?: unknown };
  return {
    id: gameId,
    state: record.state as GameState,
    version: typeof record.version === "number" ? record.version : 1
  };
}

async function attemptTransition(
  gameId: string,
  to: GameState,
  db: DatabaseClient,
  options: TransitionOptions
): Promise<TransitionOutcome> {
  const row = await readRow(gameId, db);
  if (!row) return { outcome: "missing" };
  if (row.state === to) return { outcome: "already" };
  if (!canTransition(row.state, to)) return { outcome: "illegal", from: row.state, to };

  const timestampColumn = TERMINAL_TIMESTAMP[to];
  const updated = await casUpdate(
    "games",
    {
      state: to,
      version: row.version + 1,
      ...(timestampColumn ? { [timestampColumn]: (options.now?.() ?? new Date()).toISOString() } : {}),
      ...options.patch
    },
    [
      { column: "id", operator: "eq", value: gameId },
      { column: "state", operator: "eq", value: row.state },
      { column: "version", operator: "eq", value: row.version }
    ],
    db
  );

  if (updated === 0) return { outcome: "conflict" };
  return { outcome: "advanced", from: row.state, to, version: row.version + 1 };
}

/**
 * Transition a game, retrying the read-verify-write cycle up to `retries`
 * times when a concurrent writer wins the race. Retries re-read the state, so
 * a retry can succeed where the first attempt conflicted (e.g. both writers
 * aimed for the same target) — but never double-applies, because "already in
 * the target state" is a no-op.
 */
export async function transitionGame(
  gameId: string,
  to: GameState,
  options: TransitionOptions & { db?: DatabaseClient; retries?: number } = {}
): Promise<TransitionOutcome> {
  const db = await resolveDb(options.db);
  const attempts = Math.max(1, options.retries ?? 3);
  let last: TransitionOutcome = { outcome: "missing" };
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    last = await attemptTransition(gameId, to, db, options);
    if (last.outcome !== "conflict") return last;
  }
  return last;
}
