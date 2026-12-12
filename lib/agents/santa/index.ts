import { assignments, games, players, type DatabaseClient } from "../../db";
import { send as outboundSend } from "../../linq/outbound";
import type { Player } from "../../types";
import { copy } from "../conductor/copy";

export interface SantaDependencies {
  db?: DatabaseClient;
  send?: typeof outboundSend;
  appUrl?: string;
}

function assertNotBlocked(status: string, purpose: string): void {
  if (status === "blocked") throw new Error(`Santa reveal blocked by Guardian: ${purpose}`);
}

function activeById(gamePlayers: Player[]): Map<string, Player> {
  return new Map(gamePlayers.filter((player) => player.state !== "LEFT").map((player) => [player.id, player]));
}

export async function reveal(gameId: string, deps: SantaDependencies = {}): Promise<void> {
  const db = deps.db;
  const send = deps.send ?? outboundSend;
  const game = await games.getById(gameId, db);
  if (!game) throw new Error(`Game not found: ${gameId}`);
  if (game.state === "REVEALED" || game.state === "CLOSED") return;
  if (game.state !== "READY") throw new Error(`Game is not ready to reveal: ${game.state}`);
  if (!game.group_chat_id) throw new Error("Game has no group chat");

  const gamePlayers = await players.listByGame(gameId, db);
  const byId = activeById(gamePlayers);
  const gameAssignments = (await assignments.listByGame(gameId, db)).reverse();
  if (gameAssignments.length === 0) throw new Error("Game has no assignments");

  assertNotBlocked(
    (
      await send(
        {
          gameId,
          chatId: game.group_chat_id,
          parts: [{ type: "text", value: copy.santaTease }],
          idempotencyKey: `game:${gameId}:santa:tease`,
          agent: "santa"
        },
        { db }
      )
    ).status,
    "tease"
  );

  for (const assignment of gameAssignments) {
    const giver = byId.get(assignment.giver_id);
    const receiver = byId.get(assignment.receiver_id);
    if (!giver?.dm_chat_id || !receiver) continue;
    assertNotBlocked(
      (
        await send(
          {
            gameId,
            chatId: giver.dm_chat_id,
            parts: [{ type: "text", value: copy.santaRevealDm(receiver.display_name) }],
            idempotencyKey: `game:${gameId}:santa:reveal-dm:${giver.id}`,
            agent: "santa"
          },
          { db }
        )
      ).status,
      `reveal-dm:${giver.id}`
    );
    if (giver.state !== "REVEALED") await players.update(giver.id, { state: "REVEALED" }, db);
  }

  assertNotBlocked(
    (
      await send(
        {
          gameId,
          chatId: game.group_chat_id,
          parts: [{ type: "text", value: copy.santaGroupReveal }],
          effect: { name: "confetti", type: "screen" },
          idempotencyKey: `game:${gameId}:santa:group-confetti`,
          agent: "santa"
        },
        { db }
      )
    ).status,
    "group-confetti"
  );

  await games.update(gameId, { state: "REVEALED" }, db);

  const baseUrl = (deps.appUrl ?? process.env.NEXT_PUBLIC_APP_URL ?? "").trim();
  if (!baseUrl) return;
  const shareUrl = `${baseUrl.replace(/\/$/, "")}/?ref=${encodeURIComponent(game.ref_code)}`;
  for (const player of byId.values()) {
    if (!player.dm_chat_id) continue;
    await send(
      {
        gameId,
        chatId: player.dm_chat_id,
        parts: [{ type: "text", value: copy.shareHook(shareUrl) }],
        idempotencyKey: `game:${gameId}:santa:share:${player.id}`,
        agent: "santa"
      },
      { db }
    );
  }
}
