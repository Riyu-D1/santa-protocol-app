import { canTransition } from "../game/states";
import type { ConversationStore } from "./ports";
import type { EngineAssignment, EngineExclusion, EngineGame, EngineGameState, EnginePlayer } from "./types";

function clone<T>(value: T): T {
  return structuredClone(value);
}

/**
 * In-memory implementation of the WS-C port. It honours the same conditional
 * transition and atomic-draw semantics required from the Postgres adapter, so
 * engine tests exercise the real concurrency contract without a database.
 */
export class InMemoryConversationStore implements ConversationStore {
  readonly games = new Map<string, EngineGame>();
  readonly players = new Map<string, EnginePlayer>();
  readonly wishlists = new Map<string, string[]>();
  readonly exclusions = new Map<string, EngineExclusion[]>();
  readonly assignments = new Map<string, EngineAssignment[]>();
  readonly pendingRoutes = new Map<string, string>();
  readonly cancellations = new Map<string, string>();
  readonly optOuts = new Set<string>();
  readonly helpReplies = new Map<string, string[]>();
  readonly unmatchedPhrases: Array<{ redactedPhrase: string; gameId: string | null }> = [];
  readonly flags = new Map<string, Map<string, string>>();

  private stamp(game: EngineGame): EngineGame {
    return { ...game, updatedAt: new Date().toISOString() };
  }

  async createGame(input: Omit<EngineGame, "version" | "createdAt" | "updatedAt">): Promise<EngineGame> {
    if (this.games.has(input.id) || [...this.games.values()].some((game) => game.code === input.code)) {
      throw new Error("game code or id already exists");
    }
    const now = new Date().toISOString();
    const game: EngineGame = { ...input, version: 1, createdAt: now, updatedAt: now };
    this.games.set(game.id, game);
    return clone(game);
  }

  async getGame(gameId: string): Promise<EngineGame | null> {
    return clone(this.games.get(gameId) ?? null);
  }

  async findGameByCode(code: string): Promise<EngineGame | null> {
    const normalised = code.trim().toUpperCase();
    return clone([...this.games.values()].find((game) => game.code === normalised) ?? null);
  }

  async updateGame(gameId: string, patch: Partial<EngineGame>): Promise<EngineGame | null> {
    const game = this.games.get(gameId);
    if (!game) return null;
    const next = this.stamp({ ...game, ...patch, id: game.id, version: game.version + 1 });
    this.games.set(gameId, next);
    return clone(next);
  }

  async transitionGame(
    gameId: string,
    expected: EngineGameState,
    nextState: EngineGameState,
    patch: Partial<EngineGame> = {}
  ): Promise<EngineGame | null> {
    const game = this.games.get(gameId);
    if (!game || game.state !== expected || !canTransition(expected, nextState)) return null;
    const next = this.stamp({ ...game, ...patch, id: game.id, state: nextState, version: game.version + 1 });
    this.games.set(gameId, next);
    return clone(next);
  }

  async performDraw(gameId: string, assignments: EngineAssignment[], drawnAt: string, removePlayerIds: string[] = []): Promise<EngineGame | null> {
    const game = this.games.get(gameId);
    if (!game || game.state !== "OPEN" || !canTransition("OPEN", "DRAWN")) return null;
    for (const playerId of removePlayerIds) {
      const player = this.players.get(playerId);
      if (player?.gameId === gameId) this.players.set(playerId, { ...player, state: "LEFT", leftAt: drawnAt });
    }
    this.assignments.set(gameId, clone(assignments));
    const next = this.stamp({ ...game, state: "DRAWN", drawnAt, version: game.version + 1 });
    this.games.set(gameId, next);
    return clone(next);
  }

  async reopenDraw(gameId: string): Promise<EngineGame | null> {
    const game = this.games.get(gameId);
    if (!game || game.state !== "DRAWN" || game.drawAnnouncedAt) return null;
    this.assignments.delete(gameId);
    const next = this.stamp({ ...game, state: "OPEN", drawnAt: null, version: game.version + 1 });
    this.games.set(gameId, next);
    return clone(next);
  }

  async createPlayer(input: Omit<EnginePlayer, "lastInteractionAt">): Promise<EnginePlayer> {
    const player: EnginePlayer = { ...input, lastInteractionAt: input.joinedAt };
    this.players.set(player.id, player);
    return clone(player);
  }

  async updatePlayer(playerId: string, patch: Partial<EnginePlayer>): Promise<EnginePlayer | null> {
    const player = this.players.get(playerId);
    if (!player) return null;
    const next = { ...player, ...patch, id: player.id };
    this.players.set(playerId, next);
    return clone(next);
  }

  async findPlayer(gameId: string, handle: string): Promise<EnginePlayer | null> {
    return clone([...this.players.values()].find((player) => player.gameId === gameId && player.handle === handle) ?? null);
  }

  async getPlayer(playerId: string): Promise<EnginePlayer | null> {
    return clone(this.players.get(playerId) ?? null);
  }

  async listPlayers(gameId: string): Promise<EnginePlayer[]> {
    return clone([...this.players.values()].filter((player) => player.gameId === gameId));
  }

  async listMemberships(handle: string): Promise<Array<{ game: EngineGame; player: EnginePlayer }>> {
    return [...this.players.values()]
      .filter((player) => player.handle === handle)
      .map((player) => ({ player, game: this.games.get(player.gameId) }))
      .filter((entry): entry is { game: EngineGame; player: EnginePlayer } => Boolean(entry.game))
      .map(clone);
  }

  async listHostedGames(handle: string): Promise<EngineGame[]> {
    return clone([...this.games.values()].filter((game) => game.hostHandle === handle));
  }

  async listActiveGames(): Promise<EngineGame[]> {
    return clone([...this.games.values()].filter((game) => game.state === "OPEN" || game.state === "DRAWN"));
  }

  async listWishlist(playerId: string): Promise<string[]> {
    return [...(this.wishlists.get(playerId) ?? [])];
  }

  async appendWishlist(playerId: string, item: string): Promise<void> {
    const list = this.wishlists.get(playerId) ?? [];
    list.push(item);
    this.wishlists.set(playerId, list);
  }

  async clearWishlist(playerId: string): Promise<void> {
    this.wishlists.set(playerId, []);
  }

  async listExclusions(gameId: string): Promise<EngineExclusion[]> {
    return clone(this.exclusions.get(gameId) ?? []);
  }

  private static pairKey(first: string, second: string): string {
    return [first, second].sort().join(":");
  }

  async addExclusion(exclusion: EngineExclusion): Promise<void> {
    const list = this.exclusions.get(exclusion.gameId) ?? [];
    const key = InMemoryConversationStore.pairKey(exclusion.playerAId, exclusion.playerBId);
    if (!list.some((entry) => InMemoryConversationStore.pairKey(entry.playerAId, entry.playerBId) === key)) {
      list.push(clone(exclusion));
      this.exclusions.set(exclusion.gameId, list);
    }
  }

  async removeExclusion(gameId: string, playerAId: string, playerBId: string): Promise<boolean> {
    const list = this.exclusions.get(gameId) ?? [];
    const key = InMemoryConversationStore.pairKey(playerAId, playerBId);
    const next = list.filter((entry) => InMemoryConversationStore.pairKey(entry.playerAId, entry.playerBId) !== key);
    this.exclusions.set(gameId, next);
    return next.length !== list.length;
  }

  async listAssignments(gameId: string): Promise<EngineAssignment[]> {
    return clone(this.assignments.get(gameId) ?? []);
  }

  async getPendingRoute(handle: string): Promise<string | null> {
    return this.pendingRoutes.get(handle) ?? null;
  }

  async setPendingRoute(handle: string, gameId: string): Promise<void> {
    this.pendingRoutes.set(handle, gameId);
  }

  async clearPendingRoute(handle: string): Promise<void> {
    this.pendingRoutes.delete(handle);
  }

  async getCancelConfirmation(gameId: string): Promise<string | null> {
    return this.cancellations.get(gameId) ?? null;
  }

  async setCancelConfirmation(gameId: string, expiresAt: string): Promise<void> {
    this.cancellations.set(gameId, expiresAt);
  }

  async clearCancelConfirmation(gameId: string): Promise<void> {
    this.cancellations.delete(gameId);
  }

  async isOptedOut(handle: string): Promise<boolean> {
    return this.optOuts.has(handle);
  }

  async optOut(handle: string): Promise<void> {
    this.optOuts.add(handle);
  }

  async optIn(handle: string): Promise<void> {
    this.optOuts.delete(handle);
  }

  async deleteHandleData(handle: string): Promise<void> {
    for (const player of [...this.players.values()].filter((entry) => entry.handle === handle)) {
      this.players.set(player.id, { ...player, handle: `deleted:${player.id}`, dmChatId: null, name: "deleted", state: "LEFT" });
      this.wishlists.delete(player.id);
    }
    this.pendingRoutes.delete(handle);
    this.helpReplies.delete(handle);
    this.optOuts.add(handle);
  }

  async helpReplyCountSince(handle: string, sinceIso: string): Promise<number> {
    return (this.helpReplies.get(handle) ?? []).filter((at) => at >= sinceIso).length;
  }

  async recordHelpReply(handle: string, atIso: string): Promise<void> {
    const list = this.helpReplies.get(handle) ?? [];
    list.push(atIso);
    this.helpReplies.set(handle, list);
  }

  async logUnmatchedPhrase(redactedPhrase: string, gameId: string | null): Promise<void> {
    this.unmatchedPhrases.push({ redactedPhrase, gameId });
  }

  async getGameFlag(gameId: string, key: string): Promise<string | null> {
    return this.flags.get(gameId)?.get(key) ?? null;
  }

  async setGameFlag(gameId: string, key: string, value: string): Promise<void> {
    const gameFlags = this.flags.get(gameId) ?? new Map<string, string>();
    gameFlags.set(key, value);
    this.flags.set(gameId, gameFlags);
  }
}
