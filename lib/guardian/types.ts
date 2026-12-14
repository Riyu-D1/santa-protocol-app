import type {
  GuardianContext as SharedGuardianContext,
  GuardianInput as SharedGuardianInput,
  GuardianResult as SharedGuardianResult
} from "../types";

export type GuardianRuleId = "G1" | "G2" | "G3" | "G4" | "G5" | "G6" | "G7";
export type GuardianVerdictKind = SharedGuardianResult["verdict"];
export type ChatKind = SharedGuardianInput["chatKind"];

export type GuardianInput = SharedGuardianInput;

export type GuardianVerdict = SharedGuardianResult;

export type GuardianAssignment = SharedGuardianContext["assignments"][number];

export interface GuardianPlayer {
  readonly playerId: string;
  readonly displayName: string;
  readonly nicknames?: readonly string[];
  readonly handle?: string;
}

export interface GuardianWish {
  readonly playerId: string;
  readonly details: readonly string[];
}

/**
 * Shared W0 Guardian context, plus optional enforcement metadata.
 *
 * The required `names`, `nicknames`, `handles` and `assignments` fields are
 * the contract used by W1. `gameState`, `wishes` and `wishDetails` are
 * optional because the original contract does not require them: when game
 * state is absent the Guardian conservatively treats the game as
 * pre-reveal, and wish scanning only applies when wish snippets are supplied.
 */
export interface GuardianContext extends SharedGuardianContext {
  readonly gameId?: string;
  /**
   * Ids of the players who take part in the draw: every non-LEFT player, plus
   * any LEFT player who still has an assignment. When present, the partial-
   * assignment invariant is checked against this set rather than the whole
   * roster, so a player who left before the draw cannot fail the context.
   */
  readonly pairPlayerIds?: readonly string[];
  readonly wishes?: readonly GuardianWish[];
  readonly wishDetails?: Readonly<Record<string, readonly string[]>>;
  readonly gameState?: string;
  readonly state?: string;
}

export interface RedactionContext {
  readonly players?: readonly GuardianPlayer[];
  readonly names?: Readonly<Record<string, string>>;
  readonly nicknames?: Readonly<Record<string, readonly string[]>>;
  readonly handles?: Readonly<Record<string, string>>;
  readonly wishes?: readonly GuardianWish[];
  readonly wishDetails?: Readonly<Record<string, readonly string[]>>;
}
