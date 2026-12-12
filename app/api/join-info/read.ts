import "server-only";

import type { DatabaseClient } from "@/lib/db";
import { games } from "@/lib/db";
import { loadEnv } from "@/lib/config/env";

export interface JoinInfo {
  joinNumber: string | null;
  openGameCode: string | null;
  referral: { gameName: string } | null;
  mock: boolean;
  database: "ok" | "unavailable";
}

const REF_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

function joinNumber(): string | null {
  try {
    return loadEnv().NEXT_PUBLIC_JOIN_NUMBER ?? null;
  } catch {
    return null;
  }
}

export function unavailableJoinInfo(): JoinInfo {
  return {
    joinNumber: joinNumber(),
    openGameCode: null,
    referral: null,
    mock: false,
    database: "unavailable"
  };
}

export async function readJoinInfo(ref: string | null, client?: DatabaseClient): Promise<JoinInfo> {
  // Privacy lockdown: this route never returns another person's game code.
  // The referral lookup only resolves a code the caller already knows.
  let referral: { gameName: string } | null = null;
  if (ref && REF_PATTERN.test(ref)) {
    const game = await games.getByRefCode(ref, client);
    if (game) referral = { gameName: game.name };
  }
  return {
    joinNumber: joinNumber(),
    openGameCode: null,
    referral,
    mock: false,
    database: "ok"
  };
}
