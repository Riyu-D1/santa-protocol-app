import type { DatabaseClient } from "../db/client";
import { normaliseHandle } from "./handles";
import { recordOptOut } from "./opt-outs";
import { erasePersonalDataByPhone } from "./delete";
import { createPrivacyRpc, type PrivacyRpc } from "./rpc";

async function defaultClient(db?: DatabaseClient): Promise<DatabaseClient> {
  if (db) return db;
  return (await import("../db/client")).getDatabaseClient();
}

export type DeleteMeOutcome = "erased" | "must_leave_first" | "no_data";

/**
 * DELETE ME semantics (final spec 2.2/2.7): erases one handle's data
 * immediately — but only once they have LEFT every active game. While they
 * are still active in an OPEN/DRAWN game the request is refused with
 * `must_leave_first` so mid-game erasure can never corrupt a draw.
 */
export async function assessDeleteMe(
  handle: string,
  db?: DatabaseClient
): Promise<{ outcome: DeleteMeOutcome; activeGames: number; playerRows: number }> {
  const client = await defaultClient(db);
  const normalised = normaliseHandle(handle);
  const rows = (await client.selectMany("players", {
    filters: [{ column: "handle", operator: "eq", value: normalised }],
    limit: 500
  })) as Array<{ id: string; game_id: string; state: string }>;

  if (rows.length === 0) return { outcome: "no_data", activeGames: 0, playerRows: 0 };

  let activeGames = 0;
  for (const row of rows) {
    if (row.state === "LEFT") continue;
    const game = (await client.selectById("games", row.game_id)) as { state?: string } | null;
    const gameState = game?.state ?? "";
    // Terminal game states in both the legacy and the final lifecycle.
    const terminal = ["FINISHED", "CANCELLED", "CLOSED", "REVEALED"].includes(gameState);
    if (!terminal) activeGames += 1;
  }
  return { outcome: activeGames > 0 ? "must_leave_first" : "erased", activeGames, playerRows: rows.length };
}

export interface EraseResult {
  outcome: DeleteMeOutcome;
  activeGames: number;
}

/**
 * Performs DELETE ME for one handle end to end: assessment, SQL-side erasure
 * (atomic, in the database — see the privacy migration), then a global opt-out
 * so the number is never texted again. The erasure function keys on the
 * normalised handle, which the product stores in `players.handle`.
 */
export async function performDeleteMe(
  handle: string,
  deps: { db?: DatabaseClient; rpc?: PrivacyRpc } = {}
): Promise<EraseResult> {
  const assessment = await assessDeleteMe(handle, deps.db);
  if (assessment.outcome === "must_leave_first") {
    return { outcome: "must_leave_first", activeGames: assessment.activeGames };
  }

  const normalised = normaliseHandle(handle);
  // Preferred path: the atomic SQL erasure installed by the privacy migration
  // (deletes rows per spec 2.7). Until the migration is applied — and in unit
  // tests with no database — fall back to the anonymising TypeScript erasure
  // and log loudly, because some erasure is strictly better than none.
  let sqlErasure = false;
  try {
    const rpc = deps.rpc ?? createPrivacyRpc();
    await rpc.rpc("privacy_erase_handle", { target_handle: normalised });
    sqlErasure = true;
  } catch (error) {
    if (deps.rpc) throw error;
    console.error("[trust] SQL erasure unavailable, using anonymising fallback", {
      error: error instanceof Error ? error.name : "unknown"
    });
    await erasePersonalDataByPhone(normalised, deps.db);
  }
  // Audit trail (hashes only). The anonymising fallback writes its own
  // deletion_requests row, so only audit the SQL path here. Best-effort:
  // the erasure itself must not be rolled back by an audit-write failure.
  if (sqlErasure) try {
    const client = await defaultClient(deps.db);
    const { handleHash } = await import("./handles");
    await client.insert("deletion_requests", {
      handle_hash: handleHash(normalised),
      source: "text_command",
      requested_at: new Date().toISOString(),
      completed_at: new Date().toISOString()
    });
  } catch (error) {
    console.error("[trust] deletion audit write failed", { error: error instanceof Error ? error.name : "unknown" });
  }
  await recordOptOut(normalised, "delete_me", deps.db);
  return { outcome: "erased", activeGames: 0 };
}
