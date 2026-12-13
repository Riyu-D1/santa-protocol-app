import { games, players } from "@/lib/db";
import type { DatabaseClient } from "@/lib/db/client";
import type { GameState } from "@/lib/types/enums";
import { gameStates } from "@/lib/types/enums";
import { formatLondonDate } from "./dates";
import { maskDisplayName, maskHandle } from "./mask";

export interface AdminPlayerRow {
  id: string;
  displayName: string;
  handleMask: string;
  gameCode: string;
  gameName: string;
  isOutside: boolean;
  joinedOn: string;
}

export interface AdminDemoGame {
  id: string;
  code: string;
  name: string;
  state: GameState;
}

export interface AdminSnapshot {
  outsideCount: number;
  countedOn: string;
  players: AdminPlayerRow[];
  referrals: {
    referredGames: number;
    distinctSources: number;
    games: Array<{ id: string; code: string; name: string }>;
  };
  demoGames: AdminDemoGame[];
}

export async function loadAdminSnapshot(client?: DatabaseClient, now = new Date()): Promise<AdminSnapshot> {
  const allGames = (await Promise.all(gameStates.map((state) => games.listByState(state, client)))).flat();
  const grouped = await Promise.all(
    allGames.map(async (game) => ({
      game,
      players: await players.listByGame(game.id, client)
    }))
  );
  const referred = await games.listReferred(client);
  const sources = new Set(
    referred.map((game) => game.referred_by_game_id).filter((id): id is string => Boolean(id))
  );

  const rows = grouped
    .flatMap(({ game, players: gamePlayers }) => gamePlayers.map((player) => ({ game, player })))
    .sort((left, right) => {
      if (left.player.is_outside_user !== right.player.is_outside_user) {
        return left.player.is_outside_user ? -1 : 1;
      }
      return right.player.created_at.localeCompare(left.player.created_at);
    });

  return {
    outsideCount: rows.filter(({ player }) => player.is_outside_user).length,
    countedOn: formatLondonDate(now),
    players: rows.map(({ game, player }) => ({
      id: player.id,
      displayName: maskDisplayName(player.display_name),
      handleMask: maskHandle(player.handle),
      gameCode: game.code,
      gameName: game.name,
      isOutside: player.is_outside_user,
      joinedOn: formatLondonDate(new Date(player.created_at))
    })),
    referrals: {
      referredGames: referred.length,
      distinctSources: sources.size,
      games: referred.map((game) => ({ id: game.id, code: game.code, name: game.name }))
    },
    demoGames: allGames
      .filter((game) => game.is_demo)
      .sort((left, right) => right.created_at.localeCompare(left.created_at))
      .map((game) => ({ id: game.id, code: game.code, name: game.name, state: game.state }))
  };
}

export async function setOutsideUser(
  playerId: string,
  isOutside: boolean,
  client?: DatabaseClient
): Promise<"ok" | "missing" | "bad-id"> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(playerId)) {
    return "bad-id";
  }
  const player = await players.getById(playerId, client);
  if (!player) return "missing";
  const updated = await players.update(playerId, { is_outside_user: isOutside }, client);
  return updated ? "ok" : "missing";
}


export async function retryFailedJobs(client?: DatabaseClient, now = new Date()): Promise<number> {
  const { getDatabaseClient } = await import("@/lib/db/client");
  const db = client ?? getDatabaseClient();
  if (!db.updateWhere) throw new Error("conditional updates unavailable");
  const patch = { status: "queued", attempts: 0, last_error: null, updated_at: now.toISOString() };
  const statuses = ["failed", "dead"];
  let total = 0;
  for (const status of statuses) {
    total += await db.updateWhere("outbox", { ...patch, next_attempt_at: now.toISOString(), claimed_at: null }, [
      { column: "status", operator: "eq", value: status }
    ]);
    total += await db.updateWhere("inbound_jobs", { ...patch, run_at: now.toISOString() }, [
      { column: "status", operator: "eq", value: status }
    ]);
    total += await db.updateWhere("scheduled_tasks", { ...patch, run_at: now.toISOString() }, [
      { column: "status", operator: "eq", value: status }
    ]);
  }
  return total;
}

export interface OperatorSnapshot {
  provider: {
    name: string;
    configured: boolean;
  };
  queue: {
    outboxQueued: number | null;
    outboxFailed: number | null;
    inboundJobsPending: number | null;
    scheduledTasksPending: number | null;
  };
}

function messagingProviderHealth(): OperatorSnapshot["provider"] {
  const name = process.env.MESSAGING_PROVIDER ?? (process.env.NODE_ENV === "production" ? "unconfigured" : "console");
  const configured =
    name === "fake" ||
    name === "console" ||
    (name === "linq" && Boolean(process.env.LINQ_API_KEY) && Boolean(process.env.LINQ_WEBHOOK_SECRET) && Boolean(process.env.LINQ_FROM_NUMBER || process.env.LINQ_FROM_NUMBERS)) ||
    (name === "twilio" && Boolean(process.env.TWILIO_ACCOUNT_SID) && Boolean(process.env.TWILIO_AUTH_TOKEN) && Boolean(process.env.TWILIO_FROM_NUMBER || process.env.TWILIO_FROM_NUMBERS));
  return { name, configured };
}

async function safeCount(client: DatabaseClient, table: string, filters?: { column: string; operator?: string; value: string | number | boolean }[]): Promise<number | null> {
  try {
    return await client.count(table, filters as never);
  } catch {
    return null; // table not migrated yet — the panel shows "pending migration" rather than crashing
  }
}

/**
 * Operator panel data: provider health (booleans only, never key material) and
 * job-queue depths. Tables that have not landed yet read as null.
 */
export async function loadOperatorSnapshot(client?: DatabaseClient): Promise<OperatorSnapshot> {
  const provider = messagingProviderHealth();
  try {
    const { getDatabaseClient } = await import("@/lib/db/client");
    const db = client ?? getDatabaseClient();
    const [outboxQueued, outboxFailed, inboundJobsPending, scheduledTasksPending] = await Promise.all([
      safeCount(db, "outbox", [{ column: "status", value: "queued" }]),
      safeCount(db, "outbox", [{ column: "status", value: "failed" }]),
      safeCount(db, "inbound_jobs", [{ column: "status", value: "queued" }]),
      safeCount(db, "scheduled_tasks", [{ column: "status", value: "queued" }])
    ]);
    return { provider, queue: { outboxQueued, outboxFailed, inboundJobsPending, scheduledTasksPending } };
  } catch {
    return { provider, queue: { outboxQueued: null, outboxFailed: null, inboundJobsPending: null, scheduledTasksPending: null } };
  }
}
