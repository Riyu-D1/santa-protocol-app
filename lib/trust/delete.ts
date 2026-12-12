import type { DatabaseClient } from "../db/client";
import { addSuppression } from "./suppression";
import { hashPhone } from "./phone-crypto";

async function defaultClient(db?: DatabaseClient): Promise<DatabaseClient> {
  if (db) return db;
  return (await import("../db/client")).getDatabaseClient();
}

export interface EraseResult {
  playersErased: number;
  gamesTouched: number;
}

const tombstoneName = "Deleted user";

/**
 * Erases one person's personal data everywhere it appears, across every game
 * they joined. What remains: keyed phone hashes (suppression list, tombstones)
 * and redacted message metadata needed for audit counts. Also adds them to the
 * global suppression list so they are never texted again.
 *
 * Personal data scrubbed:
 * - players: handle → `deleted:<hash>`, display_name → tombstone, dm_chat_id → null
 * - wishes: likes/dislikes/notes/sizes/raw refs cleared
 * - messages: body_redacted overwritten
 * - gift_ideas rows they authored are left (no personal data beyond budget text)
 */
export async function erasePersonalDataByPhone(phone: string, db?: DatabaseClient): Promise<EraseResult> {
  const client = await defaultClient(db);
  const hash = hashPhone(phone);
  const gamesTouched = new Set<string>();
  let playersErased = 0;

  const playerRows = (await client.selectMany("players", {
    filters: [{ column: "handle", operator: "eq", value: phone }],
    limit: 500
  })) as Array<{ id: string; game_id: string }>;

  for (const player of playerRows) {
    gamesTouched.add(player.game_id);
    playersErased += 1;
    await client.updateById("players", player.id, {
      handle: `deleted:${hash.slice(0, 24)}`,
      display_name: tombstoneName,
      dm_chat_id: null,
      state: "LEFT"
    });
    const wishes = (await client.selectMany("wishes", {
      filters: [{ column: "player_id", operator: "eq", value: player.id }],
      limit: 200
    })) as Array<{ id: string }>;
    for (const wish of wishes) {
      await client.updateById("wishes", wish.id, {
        likes: [],
        dislikes: [],
        notes: null,
        sizes_json: {},
        raw_ref: null,
        vision_summary: null
      });
    }
  }

  const inboundMessages = (await client.selectMany("messages", {
    filters: [{ column: "direction", operator: "eq", value: "in" }],
    limit: 2000
  })) as Array<{ id: string; player_id: string | null }>;
  const playerIds = new Set(playerRows.map((player) => player.id));
  for (const message of inboundMessages) {
    if (message.player_id && playerIds.has(message.player_id)) {
      await client.updateById("messages", message.id, { body_redacted: "[deleted]", player_id: null });
    }
  }

  await client.insert("deletion_requests", {
    handle_hash: hash,
    source: "text_command",
    requested_at: new Date().toISOString(),
    completed_at: new Date().toISOString()
  });
  await addSuppression(phone, "delete_me", db);

  return { playersErased, gamesTouched: gamesTouched.size };
}

export interface PurgeResult {
  gamesPurged: number;
  playersScrubbed: number;
}

/**
 * Purge job: scrubs personal data from every game whose exchange date passed
 * more than `retentionDays` ago (default 60, per privacy policy). Games without
 * an exchange date fall back to created_at + retentionDays + 30 grace days.
 * Idempotent: games already purged carry games.purged_at and are skipped.
 */
export async function purgeExpiredPersonalData(
  db?: DatabaseClient,
  options: { retentionDays?: number; now?: Date } = {}
): Promise<PurgeResult> {
  const client = await defaultClient(db);
  const retentionDays = options.retentionDays ?? 60;
  const now = options.now ?? new Date();
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  const fallbackCutoff = new Date(now.getTime() - (retentionDays + 30) * 24 * 60 * 60 * 1000).toISOString();

  // Null-filtering is not expressive in the DatabaseClient interface, so the
  // purged_at check happens in code below. Fine at expected volume (games are
  // purged once and then skipped forever).
  const candidates = (await client.selectMany("games", { limit: 1000 }).catch(() => [])) as Array<{
    id: string;
    exchange_date: string | null;
    created_at: string;
    purged_at?: string | null;
  }>;

  let gamesPurged = 0;
  let playersScrubbed = 0;

  for (const game of candidates) {
    if (game.purged_at) continue;
    const basis = game.exchange_date ?? null;
    const due = basis ? basis < cutoff : game.created_at < fallbackCutoff;
    if (!due) continue;

    const playerRows = (await client.selectMany("players", {
      filters: [{ column: "game_id", operator: "eq", value: game.id }],
      limit: 500
    })) as Array<{ id: string; handle: string }>;

    for (const player of playerRows) {
      if (player.handle.startsWith("deleted:")) continue;
      const hash = hashPhone(player.handle);
      playersScrubbed += 1;
      await client.updateById("players", player.id, {
        handle: `purged:${hash.slice(0, 24)}`,
        display_name: tombstoneName,
        dm_chat_id: null
      });
      const wishes = (await client.selectMany("wishes", {
        filters: [{ column: "player_id", operator: "eq", value: player.id }],
        limit: 200
      })) as Array<{ id: string }>;
      for (const wish of wishes) {
        await client.updateById("wishes", wish.id, {
          likes: [],
          dislikes: [],
          notes: null,
          sizes_json: {},
          raw_ref: null,
          vision_summary: null
        });
      }
    }

    const messages = (await client.selectMany("messages", {
      filters: [{ column: "game_id", operator: "eq", value: game.id }],
      limit: 2000
    })) as Array<{ id: string }>;
    for (const message of messages) {
      await client.updateById("messages", message.id, { body_redacted: "[purged]" });
    }

    await client.updateById("games", game.id, { purged_at: now.toISOString() });
    gamesPurged += 1;
  }

  return { gamesPurged, playersScrubbed };
}
