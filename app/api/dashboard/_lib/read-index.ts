import "server-only";

import { games, players } from "@/lib/db";
import { gameStates, type GameState } from "@/lib/types";
import { readReferrals } from "./read-live";

export interface DashboardGameRow {
  code: string;
  name: string;
  state: GameState;
  isDemo: boolean;
  playerCount: number;
}

export interface DashboardIndex {
  database: "ok" | "unavailable";
  games: DashboardGameRow[];
  totals: {
    games: number;
    players: number;
    referredGames: number;
    distinctSources: number;
  };
}

export async function readDashboardIndex(): Promise<DashboardIndex> {
  const referrals = await readReferrals();
  try {
    const grouped = await Promise.all(gameStates.map((state) => games.listByState(state)));
    const rows = grouped
      .flat()
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
    const counts = await Promise.all(rows.map((game) => players.countByGame(game.id)));
    const gamesOut = rows.map((game, index) => ({
      code: game.code,
      name: game.name,
      state: game.state,
      isDemo: game.is_demo,
      playerCount: counts[index] ?? 0
    }));
    const playerTotal = gamesOut.reduce((sum, game) => sum + game.playerCount, 0);
    return {
      database: "ok",
      games: gamesOut,
      totals: {
        games: gamesOut.length,
        players: playerTotal,
        referredGames: referrals.referredGames,
        distinctSources: referrals.distinctSources
      }
    };
  } catch {
    return {
      database: "unavailable",
      games: [],
      totals: {
        games: 0,
        players: 0,
        referredGames: referrals.source === "database" ? referrals.referredGames : 0,
        distinctSources: referrals.source === "database" ? referrals.distinctSources : 0
      }
    };
  }
}
