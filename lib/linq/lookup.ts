import { games, players, type DatabaseClient } from "../db";
import type { Game, GameState, Player } from "../types";

const activeStates: GameState[] = ["OPEN", "POLLING", "LOCKED", "DRAWN", "INTERVIEWING", "COLLECTING", "READY", "REVEALED"];

export interface PlayerGameContext {
  game: Game;
  player: Player;
}

export async function listActiveGames(client?: DatabaseClient): Promise<Game[]> {
  const byId = new Map<string, Game>();
  for (const state of activeStates) {
    for (const game of await games.listByState(state, client)) byId.set(game.id, game);
  }
  return [...byId.values()];
}

export async function findPlayerByHandle(handle: string, client?: DatabaseClient): Promise<PlayerGameContext | null> {
  for (const game of await listActiveGames(client)) {
    const player = await players.getByGameAndHandle(game.id, handle, client);
    if (player && player.state !== "LEFT") return { game, player };
  }
  return null;
}

export async function findPlayerInGame(gameId: string, handle: string, client?: DatabaseClient): Promise<Player | null> {
  return players.getByGameAndHandle(gameId, handle, client);
}

export async function findPlayerContextByChat(chatId: string, handle: string, client?: DatabaseClient): Promise<PlayerGameContext | null> {
  const byHandle = await findPlayerByHandle(handle, client);
  if (byHandle) return byHandle;

  for (const game of await listActiveGames(client)) {
    const gamePlayers = await players.listByGame(game.id, client);
    const player = gamePlayers.find((candidate) => candidate.dm_chat_id === chatId && candidate.state !== "LEFT");
    if (player) return { game, player };
  }
  return null;
}

export async function findGameByGroupChatId(chatId: string, handle?: string, client?: DatabaseClient): Promise<Game | null> {
  const matches = (await listActiveGames(client)).filter((game) => game.group_chat_id === chatId);
  if (matches.length <= 1 || !handle) return matches[0] ?? null;

  const senderGames: Game[] = [];
  for (const game of matches) {
    if (await players.getByGameAndHandle(game.id, handle, client)) senderGames.push(game);
  }
  return senderGames.length === 1 ? senderGames[0] : null;
}

export function isSeededOrMockPlayer(game: Game | null, player: Player | null): boolean {
  if (game?.is_demo) return true;
  if (!player) return false;
  return player.is_outside_user === false || player.display_name.toUpperCase().includes("MOCK");
}
