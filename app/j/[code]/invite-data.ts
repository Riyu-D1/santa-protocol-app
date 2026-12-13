import "server-only";

import { games, players, type DatabaseClient } from "@/lib/db";
import { normaliseGameCode } from "@/lib/game/invite";
import type { GameState } from "@/lib/types/enums";

export interface InviteGame {
  code: string;
  name: string;
  state: GameState;
  playerCount: number;
  mock: boolean;
}

export type InviteGameResult =
  | { status: "found"; game: InviteGame }
  | { status: "not-found" }
  | { status: "unavailable" };

export function canJoinGame(state: GameState): boolean {
  // New lifecycle: joining is only ever possible while the game is OPEN.
  // Legacy POLLING/LOCKED states are pre-draw but closed to late joiners.
  return state === "OPEN";
}

function decodeRouteParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function demoMode(): boolean {
  return process.env.DEMO_MODE === "true";
}

function mockInviteGame(code: string): InviteGame {
  return {
    code,
    name: "MOCK North Pole desk",
    state: "OPEN",
    playerCount: 3,
    mock: true
  };
}

export async function readInviteGame(routeCode: string, client?: DatabaseClient): Promise<InviteGameResult> {
  const code = normaliseGameCode(decodeRouteParam(routeCode));
  if (!code) return { status: "not-found" };

  try {
    const game = await games.getByCode(code, client);
    if (game) {
      const roster = await players.listByGame(game.id, client);
      const playerCount = roster.filter((player) => player.state !== "LEFT").length;
      return {
        status: "found",
        game: {
          code: game.code,
          name: game.name,
          state: game.state,
          playerCount,
          mock: false
        }
      };
    }
  } catch {
    if (code === "MOCK" && demoMode()) return { status: "found", game: mockInviteGame(code) };
    return { status: "unavailable" };
  }

  if (code === "MOCK" && demoMode()) return { status: "found", game: mockInviteGame(code) };
  return { status: "not-found" };
}
