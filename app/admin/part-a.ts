import { existsSync } from "node:fs";
import path from "node:path";
import { loadEnv, type EnvSource } from "@/lib/config/env";
import { games } from "@/lib/db";
import type { DatabaseClient } from "@/lib/db/client";
import type { Game } from "@/lib/types/database";
import { gameStates, type GameState } from "@/lib/types/enums";
import { DemoControlError, type DemoControlCode } from "@/app/api/demo/start/create-demo-game";

const NEXT_STATE: Record<GameState, GameState | null> = {
  DRAFT: "OPEN",
  OPEN: "POLLING",
  POLLING: "LOCKED",
  LOCKED: "DRAWN",
  DRAWN: "INTERVIEWING",
  INTERVIEWING: "COLLECTING",
  COLLECTING: "READY",
  READY: "REVEALED",
  REVEALED: "CLOSED",
  CLOSED: null,
  CANCELLED: null,
  FINISHED: null,
  EXPIRED: null
};

export type DemoCall =
  | {
      ok: true;
      via: "stub" | "part-a";
      code: string;
      state?: GameState;
      verdict?: "allow" | "block" | "rewrite" | null;
      ruleId?: string | null;
      mock?: boolean;
    }
  | { ok: false; error: DemoControlCode };

export function partARouteMounted(
  kind: "advance" | "leak",
  exists: (file: string) => boolean = existsSync
): boolean {
  return [
    path.join(process.cwd(), "app/api/demo", kind, "route.ts"),
    path.join(process.cwd(), "app/api/demo", kind, "route.js"),
    path.join(process.cwd(), ".next/server/app/api/demo", kind, "route.js")
  ].some((file) => exists(file));
}

function readRecord(body: unknown): Record<string, unknown> | null {
  return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
}

function readState(body: unknown): GameState | null {
  const record = readRecord(body);
  if (!record) return null;
  const nested = readRecord(record.game);
  const candidates = [record.state, nested?.state];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && gameStates.includes(candidate as GameState)) {
      return candidate as GameState;
    }
  }
  return null;
}

function verdictSource(body: unknown): Record<string, unknown> | null {
  const record = readRecord(body);
  if (!record) return null;
  return readRecord(record.verdict) ?? readRecord(record.result) ?? record;
}

function readVerdict(body: unknown): "allow" | "block" | "rewrite" | null {
  const candidate = verdictSource(body)?.verdict;
  return candidate === "allow" || candidate === "block" || candidate === "rewrite" ? candidate : null;
}

function readRule(body: unknown): string | null {
  const source = verdictSource(body);
  const record = readRecord(body);
  const candidate = source?.ruleId ?? source?.rule_id ?? record?.ruleId ?? record?.rule_id;
  return typeof candidate === "string" && /^G[1-7]$/.test(candidate) ? candidate : null;
}

function readMock(body: unknown): boolean {
  const record = readRecord(body);
  return record?.mock === true || record?.label === "MOCK";
}

async function readResponse(response: Response): Promise<{ status: number; body: unknown }> {
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

async function callPartA(
  kind: "advance" | "leak",
  game: Game,
  options: { origin: string; envSource?: EnvSource; fetchImpl?: typeof fetch; mounted?: boolean }
): Promise<{ status: number; body: unknown } | "missing"> {
  const mounted = options.mounted ?? partARouteMounted(kind);
  if (!mounted) return "missing";

  const env = loadEnv(options.envSource);
  if (!env.ADMIN_TOKEN) throw new DemoControlError("no-token");
  const request = new Request(new URL(`/api/demo/${kind}`, options.origin), {
    method: "POST",
    cache: "no-store",
    headers: {
      authorization: `Bearer ${env.ADMIN_TOKEN}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({ gameId: game.id, code: game.code })
  });

  if (options.fetchImpl) return readResponse(await options.fetchImpl(request));

  if (kind === "leak") {
    const mod = await import("@/app/api/demo/leak/route");
    return readResponse(await mod.POST(request));
  }

  return readResponse(await fetch(request));
}

/**
 * Labelled stub for Part A's POST /api/demo/advance.
 * Used only when that route is not mounted. It steps one demo game forward.
 */
async function stubAdvance(game: Game, client?: DatabaseClient): Promise<DemoCall> {
  const next = NEXT_STATE[game.state];
  if (!next) return { ok: false, error: "closed" };
  const updated = await games.update(game.id, { state: next }, client);
  if (!updated) return { ok: false, error: "missing" };
  return { ok: true, via: "stub", code: updated.code, state: updated.state };
}

/**
 * Labelled stub for Part A's POST /api/demo/leak.
 * It does not invent a Guardian block or write a guardian event.
 */
function stubLeak(game: Game): DemoCall {
  return { ok: true, via: "stub", code: game.code, verdict: null, ruleId: null };
}

async function prepare(game: Game, envSource?: EnvSource): Promise<DemoCall | null> {
  const env = loadEnv(envSource);
  if (!env.DEMO_MODE) return { ok: false, error: "demo-off" };
  if (!env.ADMIN_TOKEN) return { ok: false, error: "no-token" };
  if (!game.is_demo) return { ok: false, error: "not-demo" };
  return null;
}

export async function advanceDemoGame(
  game: Game,
  options: { origin: string; client?: DatabaseClient; envSource?: EnvSource; fetchImpl?: typeof fetch; mounted?: boolean }
): Promise<DemoCall> {
  const refused = await prepare(game, options.envSource);
  if (refused) return refused;

  let called: { status: number; body: unknown } | "missing";
  try {
    called = await callPartA("advance", game, options);
  } catch (error) {
    if (error instanceof DemoControlError) return { ok: false, error: error.code };
    return { ok: false, error: "part-a" };
  }
  if (called === "missing") return stubAdvance(game, options.client);
  if (!called.status || called.status >= 400) return { ok: false, error: "part-a" };
  return { ok: true, via: "part-a", code: game.code, state: readState(called.body) ?? undefined };
}

export async function leakDemoGame(
  game: Game,
  options: { origin: string; client?: DatabaseClient; envSource?: EnvSource; fetchImpl?: typeof fetch; mounted?: boolean }
): Promise<DemoCall> {
  const refused = await prepare(game, options.envSource);
  if (refused) return refused;

  let called: { status: number; body: unknown } | "missing";
  try {
    called = await callPartA("leak", game, options);
  } catch (error) {
    if (error instanceof DemoControlError) return { ok: false, error: error.code };
    return { ok: false, error: "part-a" };
  }
  if (called === "missing") return stubLeak(game);
  if (called.status >= 400) return { ok: false, error: "part-a" };
  return {
    ok: true,
    via: "part-a",
    code: game.code,
    verdict: readVerdict(called.body),
    ruleId: readRule(called.body),
    mock: readMock(called.body)
  };
}
