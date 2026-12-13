import { getDatabaseClient, type DatabaseClient } from "@/lib/db/client";
import { games } from "@/lib/db/games";
import { readGameCode } from "./sms";

export type LiveCounts = {
  games: number;
  players: number;
  read: boolean;
};

function normaliseCount(value: number): number {
  if (!Number.isInteger(value) || value < 0) return 0;
  return value;
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat("en-GB").format(normaliseCount(value));
}

export async function loadLiveCounts(client?: DatabaseClient): Promise<LiveCounts> {
  try {
    const db = client ?? getDatabaseClient();
    const [gameCount, playerCount] = await Promise.all([
      db.count("games", [{ column: "is_demo", operator: "eq", value: false }]),
      db.count("players", [{ column: "is_outside_user", operator: "eq", value: true }])
    ]);
    return {
      games: normaliseCount(gameCount),
      players: normaliseCount(playerCount),
      read: true
    };
  } catch {
    return { games: 0, players: 0, read: false };
  }
}

export async function loadOpenGameCode(client?: DatabaseClient): Promise<string | null> {
  try {
    const open = await games.listByState("OPEN", client);
    return readGameCode(open[0]?.code);
  } catch {
    return null;
  }
}
