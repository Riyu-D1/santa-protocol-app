import { games, type DatabaseClient } from "../db";
import { casUpdate } from "../db/cas";
import type { Game, GameState } from "../types";

/**
 * Explicit game state machine. Every state change in the product goes through
 * `transitionGame`, which:
 *  - only allows the transitions declared in TRANSITIONS (guarded),
 *  - applies the change as a compare-and-set update keyed on the pre-state, so
 *    two webhooks or jobs running at the same moment cannot double-advance a
 *    game even across serverless instances,
 *  - writes one audit row per successful transition to agent_events.
 *
 * Backwards moves are never allowed. CANCELLED and EXPIRED are terminal and
 * reachable only from pre-lock states (after LOCKED the draw exists and the
 * game must play out).
 */
export const TRANSITIONS: Readonly<Record<GameState, readonly GameState[]>> = {
  DRAFT: ["OPEN", "CANCELLED", "EXPIRED"],
  OPEN: ["POLLING", "CANCELLED", "EXPIRED"],
  POLLING: ["LOCKED", "CANCELLED", "EXPIRED"],
  LOCKED: ["DRAWN"],
  DRAWN: ["INTERVIEWING"],
  INTERVIEWING: ["COLLECTING"],
  COLLECTING: ["READY"],
  READY: ["REVEALED"],
  REVEALED: ["CLOSED"],
  CLOSED: [],
  CANCELLED: [],
  FINISHED: [],
  EXPIRED: []
};

export function canTransitionGame(from: GameState, to: GameState): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export type TransitionResult =
  | { outcome: "advanced"; game: Game }
  | { outcome: "already"; game: Game }
  | { outcome: "illegal"; game: Game }
  | { outcome: "conflict"; game: Game };

export interface TransitionOptions {
  db?: DatabaseClient;
  /** Extra column updates applied in the same compare-and-set write. */
  patch?: Partial<Pick<Game, "budget_minor" | "group_chat_id" | "budget_poll_message_id" | "exchange_date" | "join_deadline">>;
  /** Audit summary, max 180 chars, no personal data. */
  reason?: string;
  agent?: "conductor" | "matchmaker" | "interviewer" | "giftscout" | "treasurer" | "guardian" | "santa" | "system";
  writeAudit?: boolean;
}

async function writeTransitionAudit(
  game: Game,
  from: GameState,
  to: GameState,
  reason: string,
  agent: NonNullable<TransitionOptions["agent"]>,
  db?: DatabaseClient
): Promise<void> {
  try {
    const { agentEvents } = await import("../db/agent-events");
    await agentEvents.create(
      {
        game_id: game.id,
        agent,
        kind: "state_transition",
        summary: `${from} -> ${to}: ${reason}`.slice(0, 180)
      },
      db
    );
  } catch {
    // Audit failure must never block a transition that already committed.
  }
}

/**
 * Transition a game to `to`. Returns:
 *  - `advanced` when this caller performed the transition,
 *  - `already` when the game is already in `to` (idempotent retry),
 *  - `illegal` when the transition is not in the table,
 *  - `conflict` when the row moved underneath us (another runner won the race).
 */
export async function transitionGame(
  gameId: string,
  to: GameState,
  options: TransitionOptions = {}
): Promise<TransitionResult> {
  const db = options.db;
  const game = await games.getById(gameId, db);
  if (!game) throw new Error(`Game not found: ${gameId}`);
  if (game.state === to) return { outcome: "already", game };
  if (!canTransitionGame(game.state, to)) return { outcome: "illegal", game };

  const updated = await casUpdate(
    "games",
    { state: to, ...options.patch },
    [
      { column: "id", operator: "eq", value: game.id },
      { column: "state", operator: "eq", value: game.state }
    ],
    db
  );

  if (updated === 0) return { outcome: "conflict", game };

  const next = { ...game, ...options.patch, state: to } as Game;
  if (options.writeAudit !== false) {
    await writeTransitionAudit(
      next,
      game.state,
      to,
      options.reason ?? "transition",
      options.agent ?? "conductor",
      db
    );
  }
  return { outcome: "advanced", game: next };
}
