import "server-only";

import { loadEnv } from "@/lib/config/env";
import {
  agentEvents,
  agentRuns,
  assignments,
  games,
  guardianEvents,
  messages,
  payments,
  players,
  polls
} from "@/lib/db";
import type { Game } from "@/lib/types";
import { mockPublicView } from "@/app/live/_lib/mock-fixture";
import { verifyViewerToken } from "@/app/live/_lib/viewer-token";
import {
  assertPublicSafe,
  emptyReferrals,
  isMockCode,
  parseMoment,
  toPublicView,
  type LiveMoment,
  type PublicLiveView,
  type PublicReferrals
} from "@/app/live/_lib/public-view";

export type LiveRead =
  | { ok: true; view: PublicLiveView }
  | { ok: false; status: 404 | 503; error: "not_found" | "database_unavailable" };

function demoMode(): boolean {
  try {
    return loadEnv().DEMO_MODE;
  } catch {
    return false;
  }
}

export async function readReferrals(): Promise<PublicReferrals> {
  try {
    const referred = await games.listReferred();
    const sources = new Set(
      referred.map((game) => game.referred_by_game_id).filter((id): id is string => id !== null)
    );
    return {
      referredGames: referred.length,
      distinctSources: sources.size,
      source: "database"
    };
  } catch {
    return emptyReferrals;
  }
}

async function findGame(code: string): Promise<{ game: Game | null; unavailable: boolean }> {
  const candidates = [...new Set([code.trim(), code.trim().toUpperCase(), code.trim().toLowerCase()])];
  try {
    for (const candidate of candidates) {
      const game = await games.getByCode(candidate);
      if (game) return { game, unavailable: false };
    }
    return { game: null, unavailable: false };
  } catch {
    return { game: null, unavailable: true };
  }
}

async function viewFromGame(game: Game, referrals: PublicReferrals): Promise<PublicLiveView> {
  const gameId = game.id;
  const [playerRows, pollRows, messageRows, runRows, eventRows, paymentRows, assignmentRows, workshopRows] =
    await Promise.all([
      players.listByGame(gameId),
      polls.listByGame(gameId),
      messages.listByGame(gameId),
      agentRuns.listByGame(gameId),
      guardianEvents.listByGame(gameId),
      payments.listByGame(gameId),
      assignments.listByGame(gameId),
      agentEvents.listByGame(gameId).catch(() => [])
    ]);

  const view = toPublicView({
    game,
    players: playerRows,
    polls: pollRows,
    messages: messageRows,
    runs: runRows,
    guardianEvents: eventRows,
    payments: paymentRows,
    assignments: assignmentRows,
    referrals,
    demoMode: demoMode(),
    workshopEvents: workshopRows
  });
  assertPublicSafe(view);
  return view;
}

export async function readLive(
  code: string,
  moment: LiveMoment = "board",
  viewerToken: string | null = null
): Promise<LiveRead> {
  const key = code.trim();
  if (!/^[A-Za-z0-9]{1,12}$/.test(key)) {
    return { ok: false, status: 404, error: "not_found" };
  }

  const referrals = await readReferrals();
  const found = await findGame(key);
  if (found.game) {
    // Viewer-token gate: unknown code and wrong token are the same 404, so the
    // board never confirms a code exists. Even admin-created demo games need
    // their own viewer token; only the static MOCK fixture is public.
    if (!verifyViewerToken(found.game, viewerToken)) {
      return { ok: false, status: 404, error: "not_found" };
    }
    try {
      const view = await viewFromGame(found.game, referrals);
      return { ok: true, view };
    } catch {
      return { ok: false, status: 503, error: "database_unavailable" };
    }
  }

  if (isMockCode(key)) {
    const view = mockPublicView(moment, referrals);
    assertPublicSafe(view);
    return { ok: true, view };
  }

  if (found.unavailable) return { ok: false, status: 503, error: "database_unavailable" };
  return { ok: false, status: 404, error: "not_found" };
}

export function momentFromUrl(value: string | null): LiveMoment {
  return parseMoment(value);
}
