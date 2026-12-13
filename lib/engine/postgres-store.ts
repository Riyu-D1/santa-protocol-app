import { randomGameRefCode } from "../db/games";
import type { DatabaseClient } from "../db/client";
import { getDatabaseClient } from "../db/client";
import { gameSchema, playerSchema } from "../types/database";
import { handleHash, handleLast4, normaliseHandle } from "../trust/handles";
import type { ConversationStore } from "./ports";
import type {
  EngineAssignment,
  EngineExclusion,
  EngineGame,
  EngineGameState,
  EnginePlayer
} from "./types";

function isoNow(): string {
  return new Date().toISOString();
}

function dateOnlyToTimestamp(value: string | null | undefined): string | null {
  if (!value) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00.000Z` : value;
}

function timestampToDateOnly(value: string | null | undefined): string | null {
  return value ? value.slice(0, 10) : null;
}

function asRows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null) : [];
}

function rpcRow(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) return typeof value[0] === "object" && value[0] !== null ? value[0] as Record<string, unknown> : null;
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : null;
}

function pair(first: string, second: string): [string, string] {
  return first < second ? [first, second] : [second, first];
}

function mapGame(row: unknown): EngineGame {
  const game = gameSchema.parse(row);
  return {
    id: game.id,
    code: game.code,
    name: game.name,
    hostHandle: game.host_handle ?? "",
    state: game.state as EngineGameState,
    budgetMinor: game.budget_minor > 0 ? game.budget_minor : null,
    currency: game.currency,
    exchangeDate: timestampToDateOnly(game.exchange_date),
    playerCap: game.player_cap,
    viewerTokenHash: game.viewer_token_hash,
    showPairs: game.show_pairs,
    groupRef: game.group_ref,
    version: game.version,
    drawAnnouncedAt: game.draw_announced_at,
    drawnAt: game.drawn_at,
    finishedAt: game.finished_at,
    cancelledAt: game.cancelled_at,
    createdAt: game.created_at,
    updatedAt: game.updated_at
  };
}

function mapPlayer(row: unknown, game: EngineGame): EnginePlayer {
  const player = playerSchema.parse(row);
  const handle = normaliseHandle(player.handle_normalised ?? player.handle);
  return {
    id: player.id,
    gameId: player.game_id,
    handle,
    dmChatId: player.dm_chat_id,
    name: player.name_set_at ? player.display_name : null,
    state: player.state === "LEFT" ? "LEFT" : "ACTIVE",
    isHost: handle === normaliseHandle(game.hostHandle),
    lastInteractionAt: player.last_interaction_at ?? player.updated_at,
    nameSetAt: player.name_set_at,
    joinedAt: player.created_at,
    leftAt: player.left_at,
    remindedNoNameAt: player.reminded_no_name_at
  };
}

function gamePatch(patch: Partial<EngineGame>, version: number): Record<string, unknown> {
  const out: Record<string, unknown> = { version };
  if (patch.code !== undefined) out.code = patch.code;
  if (patch.name !== undefined) out.name = patch.name;
  if (patch.hostHandle !== undefined) out.host_handle = patch.hostHandle;
  if (patch.state !== undefined) out.state = patch.state;
  if (patch.budgetMinor !== undefined) out.budget_minor = patch.budgetMinor ?? 0;
  if (patch.currency !== undefined) out.currency = patch.currency;
  if (patch.exchangeDate !== undefined) out.exchange_date = dateOnlyToTimestamp(patch.exchangeDate);
  if (patch.playerCap !== undefined) out.player_cap = patch.playerCap;
  if (patch.viewerTokenHash !== undefined) out.viewer_token_hash = patch.viewerTokenHash;
  if (patch.showPairs !== undefined) out.show_pairs = patch.showPairs;
  if (patch.groupRef !== undefined) out.group_ref = patch.groupRef;
  if (patch.drawAnnouncedAt !== undefined) out.draw_announced_at = patch.drawAnnouncedAt;
  if (patch.drawnAt !== undefined) out.drawn_at = patch.drawnAt;
  if (patch.finishedAt !== undefined) out.finished_at = patch.finishedAt;
  if (patch.cancelledAt !== undefined) out.cancelled_at = patch.cancelledAt;
  return out;
}

function playerPatch(patch: Partial<EnginePlayer>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (patch.handle !== undefined) {
    out.handle = patch.handle;
    out.handle_normalised = normaliseHandle(patch.handle);
  }
  if (patch.dmChatId !== undefined) out.dm_chat_id = patch.dmChatId;
  if (patch.name !== undefined) out.display_name = patch.name ?? "New player";
  if (patch.state !== undefined) out.state = patch.state === "LEFT" ? "LEFT" : "JOINED";
  if (patch.lastInteractionAt !== undefined) out.last_interaction_at = patch.lastInteractionAt;
  if (patch.nameSetAt !== undefined) out.name_set_at = patch.nameSetAt;
  if (patch.leftAt !== undefined) out.left_at = patch.leftAt;
  if (patch.remindedNoNameAt !== undefined) out.reminded_no_name_at = patch.remindedNoNameAt;
  return out;
}

function isFakeRpcError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("FakeDatabaseClient does not execute SQL RPCs");
}

/**
 * Postgres/Supabase implementation of the WS-C conversation store. All
 * distributed critical sections use either conditional updates or the atomic
 * draw/reopen RPCs; the engine's in-process queue is only a convenience.
 */
export class PostgresConversationStore implements ConversationStore {
  constructor(private readonly db: DatabaseClient = getDatabaseClient()) {}

  private async updateWhere(table: string, patch: object, filters: Parameters<NonNullable<DatabaseClient["updateWhere"]>>[2]): Promise<number> {
    if (!this.db.updateWhere) throw new Error("Database client does not support conditional updates");
    return this.db.updateWhere(table, patch, filters);
  }

  private async deleteWhere(table: string, filters: Parameters<NonNullable<DatabaseClient["deleteWhere"]>>[1]): Promise<number> {
    if (!this.db.deleteWhere) throw new Error("Database client does not support filtered deletes");
    return this.db.deleteWhere(table, filters);
  }

  async createGame(input: Omit<EngineGame, "version" | "createdAt" | "updatedAt">): Promise<EngineGame> {
    const row = await this.db.insert("games", {
      id: input.id,
      code: input.code,
      name: input.name,
      organiser_player_id: null,
      state: input.state,
      budget_minor: input.budgetMinor ?? 0,
      currency: input.currency,
      exchange_date: dateOnlyToTimestamp(input.exchangeDate),
      join_deadline: null,
      group_chat_id: null,
      budget_poll_message_id: null,
      rules_json: {},
      is_demo: false,
      ref_code: randomGameRefCode(),
      referred_by_game_id: null,
      host_handle: normaliseHandle(input.hostHandle),
      version: 1,
      finished_at: input.finishedAt,
      cancelled_at: input.cancelledAt,
      viewer_token_hash: input.viewerTokenHash,
      show_pairs: input.showPairs,
      group_ref: input.groupRef,
      player_cap: input.playerCap,
      draw_announced_at: input.drawAnnouncedAt,
      drawn_at: input.drawnAt
    });
    return mapGame(row);
  }

  async getGame(gameId: string): Promise<EngineGame | null> {
    const row = await this.db.selectById("games", gameId);
    return row ? mapGame(row) : null;
  }

  async findGameByCode(code: string): Promise<EngineGame | null> {
    const row = await this.db.selectOneBy("games", "code", code.trim().toUpperCase());
    return row ? mapGame(row) : null;
  }

  async updateGame(gameId: string, patch: Partial<EngineGame>): Promise<EngineGame | null> {
    // Optimistic concurrency with a short retry budget: two serverless workers
    // may read the same version before either writes. Retrying the patch is
    // safe because game patches here are absolute values, not increments.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = await this.getGame(gameId);
      if (!current) return null;
      const changed = await this.updateWhere("games", gamePatch(patch, current.version + 1), [
        { column: "id", operator: "eq", value: gameId },
        { column: "version", operator: "eq", value: current.version }
      ]);
      if (changed === 1) return this.getGame(gameId);
    }
    return null;
  }

  async transitionGame(
    gameId: string,
    expected: EngineGameState,
    next: EngineGameState,
    patch: Partial<EngineGame> = {}
  ): Promise<EngineGame | null> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = await this.getGame(gameId);
      if (!current || current.state !== expected) return null;
      const changed = await this.updateWhere("games", gamePatch({ ...patch, state: next }, current.version + 1), [
        { column: "id", operator: "eq", value: gameId },
        { column: "state", operator: "eq", value: expected },
        { column: "version", operator: "eq", value: current.version }
      ]);
      if (changed === 1) return this.getGame(gameId);
    }
    return null;
  }

  async performDraw(gameId: string, assignments: EngineAssignment[], drawnAt: string, removePlayerIds: string[] = []): Promise<EngineGame | null> {
    if (this.db.rpc) {
      try {
        const result = await this.db.rpc("engine_perform_draw_v2", {
          p_game_id: gameId,
          p_assignments: assignments.map((assignment) => ({
            giver_id: assignment.giverId,
            receiver_id: assignment.receiverId,
            seed: assignment.seed
          })),
          p_drawn_at: drawnAt,
          p_removed_player_ids: removePlayerIds
        });
        const row = rpcRow(result);
        return row ? mapGame(row) : null;
      } catch (error) {
        if (!isFakeRpcError(error)) throw error;
      }
    }

    const current = await this.getGame(gameId);
    if (!current || current.state !== "OPEN") return null;
    const changed = await this.updateWhere("games", gamePatch({ state: "DRAWN", drawnAt }, current.version + 1), [
      { column: "id", operator: "eq", value: gameId },
      { column: "state", operator: "eq", value: "OPEN" },
      { column: "version", operator: "eq", value: current.version }
    ]);
    if (changed !== 1) return null;
    for (const playerId of removePlayerIds) {
      await this.db.updateById("players", playerId, { state: "LEFT", left_at: drawnAt });
    }
    await this.db.insertMany("assignments", assignments.map((assignment) => ({
      game_id: gameId,
      giver_id: assignment.giverId,
      receiver_id: assignment.receiverId,
      seed: assignment.seed,
      drawn_at: drawnAt
    })));
    return this.getGame(gameId);
  }

  async reopenDraw(gameId: string): Promise<EngineGame | null> {
    if (this.db.rpc) {
      try {
        const result = await this.db.rpc("engine_reopen_draw", { p_game_id: gameId });
        const row = rpcRow(result);
        return row ? mapGame(row) : null;
      } catch (error) {
        if (!isFakeRpcError(error)) throw error;
      }
    }

    const current = await this.getGame(gameId);
    if (!current || current.state !== "DRAWN" || current.drawAnnouncedAt) return null;
    const changed = await this.updateWhere("games", gamePatch({ state: "OPEN", drawnAt: null }, current.version + 1), [
      { column: "id", operator: "eq", value: gameId },
      { column: "state", operator: "eq", value: "DRAWN" },
      { column: "draw_announced_at", operator: "is_null", value: null },
      { column: "version", operator: "eq", value: current.version }
    ]);
    if (changed !== 1) return null;
    await this.deleteWhere("assignments", [{ column: "game_id", operator: "eq", value: gameId }]);
    return this.getGame(gameId);
  }

  async createPlayer(input: Omit<EnginePlayer, "lastInteractionAt">): Promise<EnginePlayer> {
    const normalised = normaliseHandle(input.handle);
    const row = await this.db.insert("players", {
      id: input.id,
      game_id: input.gameId,
      handle: normalised,
      display_name: input.name ?? "New player",
      dm_chat_id: input.dmChatId,
      state: input.state === "LEFT" ? "LEFT" : "JOINED",
      consented_at: input.joinedAt,
      is_outside_user: true,
      joined_via: "manual",
      handle_normalised: normalised,
      name_set_at: input.nameSetAt,
      last_interaction_at: input.joinedAt,
      left_at: input.leftAt,
      reminded_no_name_at: input.remindedNoNameAt
    });
    if (input.isHost) {
      await this.db.updateById("games", input.gameId, { organiser_player_id: input.id });
    }
    const game = await this.getGame(input.gameId);
    if (!game) throw new Error("player created for missing game");
    return mapPlayer(row, game);
  }

  async updatePlayer(playerId: string, patch: Partial<EnginePlayer>): Promise<EnginePlayer | null> {
    const row = await this.db.updateById("players", playerId, playerPatch(patch));
    if (!row) return null;
    const parsed = playerSchema.parse(row);
    const game = await this.getGame(parsed.game_id);
    return game ? mapPlayer(row, game) : null;
  }

  async findPlayer(gameId: string, handle: string): Promise<EnginePlayer | null> {
    const rows = await this.db.selectMany("players", {
      filters: [
        { column: "game_id", operator: "eq", value: gameId },
        { column: "handle_normalised", operator: "eq", value: normaliseHandle(handle) }
      ],
      limit: 1
    });
    const game = await this.getGame(gameId);
    return rows[0] && game ? mapPlayer(rows[0], game) : null;
  }

  async getPlayer(playerId: string): Promise<EnginePlayer | null> {
    const row = await this.db.selectById("players", playerId);
    if (!row) return null;
    const parsed = playerSchema.parse(row);
    const game = await this.getGame(parsed.game_id);
    return game ? mapPlayer(row, game) : null;
  }

  async listPlayers(gameId: string): Promise<EnginePlayer[]> {
    const game = await this.getGame(gameId);
    if (!game) return [];
    const rows = await this.db.selectMany("players", { filters: [{ column: "game_id", operator: "eq", value: gameId }] });
    return rows.map((row) => mapPlayer(row, game));
  }

  async listMemberships(handle: string): Promise<Array<{ game: EngineGame; player: EnginePlayer }>> {
    const normalised = normaliseHandle(handle);
    if (this.db.rpc) {
      try {
        const rows = await this.db.rpc("engine_list_memberships", { p_handle_normalised: normalised });
        if (Array.isArray(rows)) {
          return rows.flatMap((row) => {
            if (typeof row !== "object" || row === null) return [];
            const pair = row as { player_row?: unknown; game_row?: unknown };
            const game = mapGame(pair.game_row);
            return [{ game, player: mapPlayer(pair.player_row, game) }];
          });
        }
      } catch {
        // Fake/test clients and older databases during a rolling deploy may not
        // execute the join RPC. Preserve correctness with the portable fallback;
        // migrated production databases use the single joined query above.
      }
    }

    const rows = await this.db.selectMany("players", {
      filters: [{ column: "handle_normalised", operator: "eq", value: normalised }]
    });
    const output: Array<{ game: EngineGame; player: EnginePlayer }> = [];
    for (const row of rows) {
      const parsed = playerSchema.parse(row);
      const game = await this.getGame(parsed.game_id);
      if (game) output.push({ game, player: mapPlayer(row, game) });
    }
    return output;
  }

  async listHostedGames(handle: string): Promise<EngineGame[]> {
    const rows = await this.db.selectMany("games", {
      filters: [{ column: "host_handle", operator: "eq", value: normaliseHandle(handle) }]
    });
    return rows.map(mapGame);
  }

  async listActiveGames(): Promise<EngineGame[]> {
    const rows = await this.db.selectMany("games", {
      filters: [{ column: "state", operator: "in", value: ["OPEN", "DRAWN"] }]
    });
    return rows.map(mapGame);
  }

  private async wishRows(playerId: string): Promise<Record<string, unknown>[]> {
    return asRows(await this.db.selectMany("wishes", { filters: [{ column: "player_id", operator: "eq", value: playerId }] }));
  }

  async listWishlist(playerId: string): Promise<string[]> {
    return (await this.wishRows(playerId)).flatMap((row) => Array.isArray(row.likes) ? row.likes.filter((item): item is string => typeof item === "string") : []);
  }

  async appendWishlist(playerId: string, item: string): Promise<void> {
    const rows = await this.wishRows(playerId);
    const first = rows[0];
    if (!first) {
      const player = await this.getPlayer(playerId);
      if (!player) throw new Error("wishlist player missing");
      await this.db.insert("wishes", {
        game_id: player.gameId,
        player_id: playerId,
        likes: [item],
        dislikes: [],
        sizes_json: {},
        notes: null,
        source: "text",
        raw_ref: null,
        vision_summary: null
      });
      return;
    }
    const likes = Array.isArray(first.likes) ? first.likes : [];
    await this.db.updateById("wishes", String(first.id), { likes: [...likes, item] });
  }

  async clearWishlist(playerId: string): Promise<void> {
    for (const row of await this.wishRows(playerId)) {
      await this.db.updateById("wishes", String(row.id), { likes: [], dislikes: [], notes: null, raw_ref: null, vision_summary: null });
    }
  }

  async listExclusions(gameId: string): Promise<EngineExclusion[]> {
    const rows = await this.db.selectMany("exclusions", { filters: [{ column: "game_id", operator: "eq", value: gameId }] });
    return asRows(rows).map((row) => ({
      gameId,
      playerAId: String(row.player_a),
      playerBId: String(row.player_b)
    }));
  }

  async addExclusion(exclusion: EngineExclusion): Promise<void> {
    const [first, second] = pair(exclusion.playerAId, exclusion.playerBId);
    const existing = await this.db.selectMany("exclusions", {
      filters: [
        { column: "game_id", operator: "eq", value: exclusion.gameId },
        { column: "player_a", operator: "eq", value: first },
        { column: "player_b", operator: "eq", value: second }
      ],
      limit: 1
    });
    if (existing.length > 0) return;
    await this.db.insert("exclusions", {
      game_id: exclusion.gameId,
      player_a: first,
      player_b: second,
      reason: "manual"
    });
  }

  async removeExclusion(gameId: string, playerAId: string, playerBId: string): Promise<boolean> {
    const [first, second] = pair(playerAId, playerBId);
    return (await this.deleteWhere("exclusions", [
      { column: "game_id", operator: "eq", value: gameId },
      { column: "player_a", operator: "eq", value: first },
      { column: "player_b", operator: "eq", value: second }
    ])) > 0;
  }

  async listAssignments(gameId: string): Promise<EngineAssignment[]> {
    const rows = await this.db.selectMany("assignments", { filters: [{ column: "game_id", operator: "eq", value: gameId }] });
    return asRows(rows).map((row) => ({
      gameId,
      giverId: String(row.giver_id),
      receiverId: String(row.receiver_id),
      seed: String(row.seed)
    }));
  }

  async getPendingRoute(handle: string): Promise<string | null> {
    const row = await this.db.selectOneBy("engine_pending_routes", "handle_hash", handleHash(handle));
    return row && typeof (row as Record<string, unknown>).game_id === "string" ? (row as Record<string, unknown>).game_id as string : null;
  }

  async setPendingRoute(handle: string, gameId: string): Promise<void> {
    const hash = handleHash(handle);
    const existing = await this.db.selectOneBy("engine_pending_routes", "handle_hash", hash);
    if (existing) await this.db.updateByColumn("engine_pending_routes", "handle_hash", hash, { game_id: gameId });
    else await this.db.insert("engine_pending_routes", { handle_hash: hash, game_id: gameId });
  }

  async clearPendingRoute(handle: string): Promise<void> {
    await this.deleteWhere("engine_pending_routes", [{ column: "handle_hash", operator: "eq", value: handleHash(handle) }]);
  }

  async getCancelConfirmation(gameId: string): Promise<string | null> {
    const row = await this.db.selectOneBy("engine_cancel_confirmations", "game_id", gameId);
    return row && typeof (row as Record<string, unknown>).expires_at === "string" ? (row as Record<string, unknown>).expires_at as string : null;
  }

  async setCancelConfirmation(gameId: string, expiresAt: string): Promise<void> {
    const existing = await this.db.selectOneBy("engine_cancel_confirmations", "game_id", gameId);
    if (existing) await this.db.updateByColumn("engine_cancel_confirmations", "game_id", gameId, { expires_at: expiresAt });
    else await this.db.insert("engine_cancel_confirmations", { game_id: gameId, expires_at: expiresAt });
  }

  async clearCancelConfirmation(gameId: string): Promise<void> {
    await this.deleteWhere("engine_cancel_confirmations", [{ column: "game_id", operator: "eq", value: gameId }]);
  }

  private async optOutRow(handle: string): Promise<Record<string, unknown> | null> {
    const row = await this.db.selectOneBy("opt_outs", "handle_hash", handleHash(handle));
    return row ? row as Record<string, unknown> : null;
  }

  async isOptedOut(handle: string): Promise<boolean> {
    const row = await this.optOutRow(handle);
    return Boolean(row && !row.lifted_at);
  }

  async optOut(handle: string): Promise<void> {
    const hash = handleHash(handle);
    const now = isoNow();
    const existing = await this.optOutRow(handle);
    if (existing) {
      await this.db.updateByColumn("opt_outs", "handle_hash", hash, { lifted_at: null, opted_out_at: now });
      return;
    }
    await this.db.insert("opt_outs", {
      handle_hash: hash,
      handle_last4: handleLast4(handle),
      source: "keyword_stop",
      opted_out_at: now,
      lifted_at: null
    });
  }

  async optIn(handle: string): Promise<void> {
    const hash = handleHash(handle);
    if (await this.optOutRow(handle)) {
      await this.db.updateByColumn("opt_outs", "handle_hash", hash, { lifted_at: isoNow() });
    }
  }

  async deleteHandleData(handle: string): Promise<void> {
    const normalised = normaliseHandle(handle);
    if (this.db.rpc) {
      try {
        await this.db.rpc("privacy_erase_handle", { target_handle: normalised });
      } catch (error) {
        if (!isFakeRpcError(error)) throw error;
      }
    }

    const byNormalised = await this.db.selectMany("players", {
      filters: [{ column: "handle_normalised", operator: "eq", value: normalised }],
      limit: 500
    });
    const byHandle = await this.db.selectMany("players", {
      filters: [{ column: "handle", operator: "eq", value: normalised }],
      limit: 500
    });
    const players = [...new Map([...asRows(byNormalised), ...asRows(byHandle)].map((row) => [String(row.id), row])).values()];
    for (const row of players) {
      const playerId = String(row.id);
      await this.db.updateById("players", playerId, {
        handle: `deleted:${playerId}`,
        handle_normalised: null,
        display_name: "deleted",
        dm_chat_id: null,
        handle_hash: null,
        handle_last4: null,
        state: "LEFT"
      });
      await this.clearWishlist(playerId);
      await this.deleteWhere("messages", [
        { column: "player_id", operator: "eq", value: playerId }
      ]);
      for (const column of ["giver_id", "receiver_id", "player_a", "player_b"]) {
        await this.deleteWhere(column.startsWith("player_") ? "exclusions" : "assignments", [
          { column, operator: "eq", value: playerId }
        ]);
      }
      await this.db.updateWhere?.("gift_ideas", { title: "[deleted]", why: "[deleted]", url: null }, [
        { column: "receiver_id", operator: "eq", value: playerId }
      ]);
      await this.db.updateWhere?.("gift_ideas", { title: "[deleted]", why: "[deleted]", url: null }, [
        { column: "giver_id", operator: "eq", value: playerId }
      ]);
    }
    await this.clearPendingRoute(normalised);
    await this.deleteWhere("engine_help_replies", [{ column: "handle_hash", operator: "eq", value: handleHash(normalised) }]);
    await this.optOut(normalised);
  }

  async helpReplyCountSince(handle: string, sinceIso: string): Promise<number> {
    return this.db.count("engine_help_replies", [
      { column: "handle_hash", operator: "eq", value: handleHash(handle) },
      { column: "replied_at", operator: "gte", value: sinceIso }
    ]);
  }

  async recordHelpReply(handle: string, atIso: string): Promise<void> {
    await this.db.insert("engine_help_replies", { handle_hash: handleHash(handle), replied_at: atIso });
  }

  async logUnmatchedPhrase(redactedPhrase: string, gameId: string | null): Promise<void> {
    await this.db.insert("engine_unmatched_phrases", { redacted_phrase: redactedPhrase, game_id: gameId });
  }

  async getGameFlag(gameId: string, key: string): Promise<string | null> {
    const rows = await this.db.selectMany("engine_game_flags", {
      filters: [
        { column: "game_id", operator: "eq", value: gameId },
        { column: "flag_key", operator: "eq", value: key }
      ],
      limit: 1
    });
    const row = asRows(rows)[0];
    return row && typeof row.flag_value === "string" ? row.flag_value : null;
  }

  async setGameFlag(gameId: string, key: string, value: string): Promise<void> {
    const existing = await this.getGameFlag(gameId, key);
    if (existing !== null) {
      await this.updateWhere("engine_game_flags", { flag_value: value }, [
        { column: "game_id", operator: "eq", value: gameId },
        { column: "flag_key", operator: "eq", value: key }
      ]);
      return;
    }
    await this.db.insert("engine_game_flags", { game_id: gameId, flag_key: key, flag_value: value });
  }
}

export function createPostgresConversationStore(db?: DatabaseClient): ConversationStore {
  return new PostgresConversationStore(db);
}
