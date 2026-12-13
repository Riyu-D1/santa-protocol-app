import { z } from "zod";

/**
 * The authoritative game lifecycle for the public product:
 *
 *   OPEN -> DRAWN -> FINISHED
 *     \        \
 *      -> CANCELLED (from OPEN or DRAWN)
 *
 * The old ten-state chain (POLLING/LOCKED/INTERVIEWING/COLLECTING/READY/
 * REVEALED/CLOSED) is legacy; rows in those states are mapped by migration
 * 20261213001000 and no new code may use them. `lib/types/enums.ts` keeps the
 * wider legacy enum only so old rows still parse during the transition.
 */
export const gameStates = ["OPEN", "DRAWN", "FINISHED", "CANCELLED"] as const;
export const gameStateSchema = z.enum(gameStates);
export type GameState = z.infer<typeof gameStateSchema>;

export const TERMINAL_STATES: readonly GameState[] = ["FINISHED", "CANCELLED"];

/**
 * Guards:
 *  - DRAWN only from OPEN (the draw is the only way forward).
 *  - FINISHED only from DRAWN (host CLOSE or the auto-finish scheduler).
 *  - CANCELLED from OPEN or DRAWN.
 *  - No moves out of FINISHED/CANCELLED, no backwards moves, no self-loops.
 */
export const TRANSITIONS: Readonly<Record<GameState, readonly GameState[]>> = {
  OPEN: ["DRAWN", "CANCELLED"],
  DRAWN: ["FINISHED", "CANCELLED"],
  FINISHED: [],
  CANCELLED: []
};

export function canTransition(from: GameState, to: GameState): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isTerminal(state: GameState): boolean {
  return TERMINAL_STATES.includes(state);
}
