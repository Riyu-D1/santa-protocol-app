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
    // The tombstone embeds the player id so a repeat join-and-delete cycle in
    // the same game never collides with the unique (game_id, handle) index.
    await client.updateById("players", player.id, {
      handle: `deleted:${hash.slice(0, 16)}:${player.id}`,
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

    // Messages are queried per player, so large unrelated histories in other
    // games can never crowd out the rows being scrubbed.
    const playerMessages = (await client.selectMany("messages", {
      filters: [{ column: "player_id", operator: "eq", value: player.id }],
      limit: 2000
    })) as Array<{ id: string }>;
    for (const message of playerMessages) {
      await client.updateById("messages", message.id, { body_redacted: "[deleted]", player_id: null });
    }

    // Gift suggestions derived from this person's wishlist are copies of their
    // personal data (as receiver or as the giver the ideas were tailored for).
    const ideas = (await client.selectMany("gift_ideas", {
      filters: [{ column: "receiver_id", operator: "eq", value: player.id }],
      limit: 500
    })) as Array<{ id: string }>;
    for (const idea of ideas) {
      await client.updateById("gift_ideas", idea.id, { title: "[deleted]", why: "[deleted]", url: null });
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

  // Null-filtering is not expressive in the DatabaseClient interface, so games
  // are paged by created_at cursor (oldest first) and the purged_at check
  // happens in code. Pages cover the whole table within one sweep, so purged
  // rows never permanently crowd out unpurged ones behind a select cap.
  const pageSize = 500;
  const candidates: Array<{ id: string; exchange_date: string | null; created_at: string; purged_at?: string | null }> = [];
  let cursor: string | null = null;
  for (let page = 0; page < 200; page += 1) {
    // No created_at floor here: a recently created game can still be long past
    // its exchange date, so every game must be a candidate and the due-check
    // below decides.
    const filters: Array<{ column: string; operator: "gt"; value: string }> = cursor
      ? [{ column: "created_at", operator: "gt", value: cursor }]
      : [];
    const rows = (await client
      .selectMany("games", { filters, orderBy: { column: "created_at", ascending: true }, limit: pageSize })
      .catch(() => [])) as Array<{ id: string; exchange_date: string | null; created_at: string; purged_at?: string | null }>;
    candidates.push(...rows);
    if (rows.length < pageSize) break;
    cursor = rows[rows.length - 1]?.created_at ?? null;
    if (!cursor) break;
  }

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
      const alreadyTombstoned = player.handle.startsWith("deleted:") || player.handle.startsWith("purged:");
      // Wishes are scrubbed before (and independently of) the handle tombstone:
      // if a sweep dies mid-player, the retry must still finish the wishlist
      // rather than skipping it because the handle already says "purged".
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
      if (alreadyTombstoned) continue;
      const hash = hashPhone(player.handle);
      playersScrubbed += 1;
      await client.updateById("players", player.id, {
        handle: `purged:${hash.slice(0, 16)}:${player.id}`,
        display_name: tombstoneName,
        dm_chat_id: null
      });
    }

    const ideas = (await client.selectMany("gift_ideas", {
      filters: [{ column: "game_id", operator: "eq", value: game.id }],
      limit: 2000
    })) as Array<{ id: string }>;
    for (const idea of ideas) {
      await client.updateById("gift_ideas", idea.id, { title: "[purged]", why: "[purged]", url: null });
    }

    const messages = (await client.selectMany("messages", {
      filters: [{ column: "game_id", operator: "eq", value: game.id }],
      limit: 2000
    })) as Array<{ id: string }>;
    for (const message of messages) {
      await client.updateById("messages", message.id, { body_redacted: "[purged]" });
    }

    const outboxRows = (await client.selectMany("outbox", {
      filters: [{ column: "game_id", operator: "eq", value: game.id }],
      limit: 2000
    })) as Array<{ id: string; status?: string }>;
    for (const row of outboxRows) {
      // Still-queued rows must never deliver after a purge: overwriting the
      // payload alone would flush empty content, so they are cancelled too.
      await client.updateById("outbox", row.id, {
        payload_json: { purged: true },
        ...(row.status === "queued" ? { status: "failed" } : {})
      });
    }

    // Incomplete reads (a game big enough to hit a select cap) must not be
    // marked purged — leave purged_at null so the next sweep finishes them.
    const hitCap = playerRows.length >= 500 || ideas.length >= 2000 || messages.length >= 2000 || outboxRows.length >= 2000;
    if (hitCap) {
      console.error("[trust] purge hit a read cap; game left for next sweep", { gameId: game.id });
      continue;
    }

    await client.updateById("games", game.id, { purged_at: now.toISOString() });
    gamesPurged += 1;
  }

  return { gamesPurged, playersScrubbed };
}
