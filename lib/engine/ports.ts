import type {
  BroadcastRequest,
  BroadcastResult,
  DirectMessageRequest,
  EngineAssignment,
  EngineExclusion,
  EngineGame,
  EngineGameState,
  EnginePlayer,
  GuardianDecision,
  ParsedCommand,
  ScheduledTaskRequest,
  ViewerLink
} from "./types";

/**
 * Narrow integration boundary owned by WS-C.
 *
 * WS-A persistence requirements:
 * - all handle lookups use the normalised handle supplied by the engine;
 * - game creation enforces unique id and code atomically;
 * - game state writes are conditional on the expected state and increment version;
 * - performDraw must atomically verify OPEN, insert all assignments in one write/transaction,
 *   move the game to DRAWN and return false when another worker won the race;
 * - reopenDraw must atomically verify DRAWN plus an empty drawAnnouncedAt, delete that draw's
 *   assignments and move the game back to OPEN;
 * - opt-outs survive row deletion and are keyed by the deployment's salted handle hash;
 * - viewerTokenHash maps to games.viewer_token_hash and the raw viewer token is never persisted;
 * - showPairs maps to games.show_pairs, defaults false, and may only become true after FINISHED;
 * - groupRef maps to games.group_ref and is owned by the messaging adapter once a native/fanout group exists;
 * - interaction and pending-route rows may be implementation details, but must be shared
 *   across webhook workers so multi-game routing is stable;
 * - all game-mutating work for one game is serialised with the Postgres advisory lock or
 *   versioned conditional updates plus retries; the engine's in-process queue is only a
 *   single-worker convenience, not a distributed consistency mechanism.
 *
 * WS-B messaging requirements:
 * - sendDirect and broadcast are durable/idempotent by idempotencyKey;
 * - broadcast chooses a native provider group only when every recipient can be reached there,
 *   otherwise it fans out direct texts;
 * - provider capabilities, rate limiting and webhook acknowledgement stay behind this port;
 * - DirectMessageRequest.system is reserved for one final compliance confirmation and is the
 *   only message allowed to bypass suppression; ordinary game text must re-check opt-outs at send time.
 * - SchedulerPort.schedule must persist dedupeKey atomically so retries never duplicate nudges.
 */
export interface ConversationStore {
  createGame(game: Omit<EngineGame, "version" | "createdAt" | "updatedAt">): Promise<EngineGame>;
  getGame(gameId: string): Promise<EngineGame | null>;
  findGameByCode(code: string): Promise<EngineGame | null>;
  updateGame(gameId: string, patch: Partial<EngineGame>): Promise<EngineGame | null>;
  transitionGame(
    gameId: string,
    expected: EngineGameState,
    next: EngineGameState,
    patch?: Partial<EngineGame>
  ): Promise<EngineGame | null>;
  performDraw(gameId: string, assignments: EngineAssignment[], drawnAt: string, removePlayerIds?: string[]): Promise<EngineGame | null>;
  reopenDraw(gameId: string): Promise<EngineGame | null>;

  createPlayer(player: Omit<EnginePlayer, "joinedAt" | "lastInteractionAt"> & { joinedAt: string }): Promise<EnginePlayer>;
  updatePlayer(playerId: string, patch: Partial<EnginePlayer>): Promise<EnginePlayer | null>;
  findPlayer(gameId: string, handle: string): Promise<EnginePlayer | null>;
  getPlayer(playerId: string): Promise<EnginePlayer | null>;
  listPlayers(gameId: string): Promise<EnginePlayer[]>;
  listMemberships(handle: string): Promise<Array<{ game: EngineGame; player: EnginePlayer }>>;
  listHostedGames(handle: string): Promise<EngineGame[]>;
  listActiveGames(): Promise<EngineGame[]>;

  listWishlist(playerId: string): Promise<string[]>;
  appendWishlist(playerId: string, item: string): Promise<void>;
  clearWishlist(playerId: string): Promise<void>;

  listExclusions(gameId: string): Promise<EngineExclusion[]>;
  addExclusion(exclusion: EngineExclusion): Promise<void>;
  removeExclusion(gameId: string, playerAId: string, playerBId: string): Promise<boolean>;

  listAssignments(gameId: string): Promise<EngineAssignment[]>;

  getPendingRoute(handle: string): Promise<string | null>;
  setPendingRoute(handle: string, gameId: string): Promise<void>;
  clearPendingRoute(handle: string): Promise<void>;

  getCancelConfirmation(gameId: string): Promise<string | null>;
  setCancelConfirmation(gameId: string, expiresAt: string): Promise<void>;
  clearCancelConfirmation(gameId: string): Promise<void>;

  isOptedOut(handle: string): Promise<boolean>;
  optOut(handle: string): Promise<void>;
  optIn(handle: string): Promise<void>;
  deleteHandleData(handle: string): Promise<void>;

  helpReplyCountSince(handle: string, sinceIso: string): Promise<number>;
  recordHelpReply(handle: string, atIso: string): Promise<void>;
  logUnmatchedPhrase(redactedPhrase: string, gameId: string | null): Promise<void>;

  getGameFlag(gameId: string, key: string): Promise<string | null>;
  setGameFlag(gameId: string, key: string, value: string): Promise<void>;
}

export interface MessagingPort {
  capabilities: {
    groups: boolean;
    maxGroupSize: number;
  };
  sendDirect(message: DirectMessageRequest): Promise<void>;
  broadcast(message: BroadcastRequest): Promise<BroadcastResult | void>;
}

export interface GuardianPort {
  screenDirect(message: DirectMessageRequest, context: {
    game: EngineGame | null;
    players: EnginePlayer[];
    assignments: EngineAssignment[];
    wishlists: Readonly<Record<string, readonly string[]>>;
  }): Promise<GuardianDecision>;
  screenBroadcast(message: BroadcastRequest, context: {
    game: EngineGame;
    players: EnginePlayer[];
    assignments: EngineAssignment[];
    wishlists: Readonly<Record<string, readonly string[]>>;
  }): Promise<GuardianDecision>;
}

export interface SchedulerPort {
  schedule(task: ScheduledTaskRequest): Promise<void>;
}

/**
 * Viewer-token integration owned by WS-A/WS-D. The port mints a random token,
 * returns the private URL once, and returns only the hash for persistence;
 * the raw token must never be stored or logged by the engine/store.
 */
export interface ViewerLinkPort {
  create(gameId: string, code: string): Promise<ViewerLink | null>;
}

export interface AiIntentPort {
  classify(text: string): Promise<ParsedCommand | null>;
}

export interface GiftScoutPort {
  answerQuestion(input: {
    game: EngineGame;
    giver: EnginePlayer;
    receiver: EnginePlayer;
    question: string;
    wishlist: readonly string[];
    budgetMinor: number | null;
    currency: string;
  }): Promise<{ text: string; ideaCount: number } | null>;
}



export interface WishlistStructuringPort {
  /** Returns one concise item, or null when no safe structured rewrite is available. */
  structure(text: string): Promise<string | null>;
}

export interface MediaUnderstandingPort {
  understand(input: { url: string; mime: string; kind: string }): Promise<string | null>;
}

export interface WorkshopEventPort {
  record(input: {
    gameId: string;
    agent: "conductor" | "interviewer" | "matchmaker" | "treasurer" | "giftscout" | "system";
    kind: "join" | "player_added" | "wishlist" | "draw" | "budget" | "search" | "group_created";
    count?: number | null;
  }): Promise<void>;
}

export interface ClockPort {
  now(): Date;
}

export interface IdPort {
  id(kind: "game" | "player" | "assignment"): string;
  gameCode(): string;
}
