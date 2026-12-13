import type { DatabaseClient } from "../db/client";
import { recordOptOut } from "./opt-outs";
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

  const byHandle = (await client.selectMany("players", {
    filters: [{ column: "handle", operator: "eq", value: phone }],
    limit: 500
  })) as Array<{ id: string; game_id: string }>;
  const byNormalised = (await client.selectMany("players", {
    filters: [{ column: "handle_normalised", operator: "eq", value: phone }],
    limit: 500
  })) as Array<{ id: string; game_id: string }>;
  const playerRows = [...new Map([...byHandle, ...byNormalised].map((row) => [row.id, row])).values()];

  for (const player of playerRows) {
    gamesTouched.add(player.game_id);
    playersErased += 1;
    // The tombstone embeds the player id so a repeat join-and-delete cycle in
    // the same game never collides with the unique (game_id, handle) index.
    await client.updateById("players", player.id, {
      handle: `deleted:${hash.slice(0, 16)}:${player.id}`,
      display_name: tombstoneName,
      dm_chat_id: null,
      handle_normalised: null,
      handle_hash: null,
      handle_last4: null,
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
  await recordOptOut(phone, "delete_me", db);

  return { playersErased, gamesTouched: gamesTouched.size };
}
