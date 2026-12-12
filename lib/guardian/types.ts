export type GuardianRuleId = 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6' | 'G7';
export type GuardianVerdictKind = 'allow' | 'block' | 'rewrite';
export type ChatKind = 'group' | 'dm';

export interface GuardianInput {
  readonly gameId: string;
  readonly chatId: string;
  readonly chatKind: ChatKind;
  readonly recipientPlayerIds: readonly string[];
  readonly text: string;
  readonly attachments?: readonly unknown[];
  readonly agent: string;
}

export interface GuardianPlayer {
  readonly playerId: string;
  readonly displayName: string;
  readonly nicknames?: readonly string[];
  readonly handle?: string;
}

export interface GuardianAssignment {
  readonly giverId: string;
  readonly receiverId: string;
}

export interface GuardianWish {
  readonly playerId: string;
  readonly details: readonly string[];
}

/**
 * Context needed by the deterministic rule engine.
 *
 * `assignments` may be an empty array before the draw. Once `gameState` is
 * DRAWN or later it must contain the complete draw. `wishes` is optional
 * because the original contract did not type it, but supplying exact wish
 * snippets is what lets G5 catch indirect leaks such as "the one who likes
 * climbing".
 */
export interface GuardianContext {
  readonly gameId: string;
  readonly players: readonly GuardianPlayer[];
  readonly assignments: readonly GuardianAssignment[];
  readonly wishes?: readonly GuardianWish[];
  readonly wishDetails?: Readonly<Record<string, readonly string[]>>;
  readonly gameState?: string;
  readonly state?: string;
}

export interface GuardianVerdict {
  readonly verdict: GuardianVerdictKind;
  readonly ruleId: GuardianRuleId | null;
  readonly reason: string;
  readonly safeText?: string;
}

export interface RedactionContext {
  readonly players?: readonly GuardianPlayer[];
  readonly wishes?: readonly GuardianWish[];
  readonly wishDetails?: Readonly<Record<string, readonly string[]>>;
}
