import { loadEnv } from "@/lib/config/env";
import { games } from "@/lib/db";
import type { Game } from "@/lib/types/database";
import { z } from "zod";
import { createDemoGame, DemoControlError } from "@/app/api/demo/start/create-demo-game";
import { ADMIN_COOKIE, readCookie, sessionMatches, tokensMatch } from "../auth";
import { allowUnlockAttempt, clientIp, originAllowed, resetUnlockAttempts } from "../rate-limit";
import { markDemoPaymentsPaid } from "../demo-payments";
import { advanceDemoGame, leakDemoGame } from "../part-a";
import { adminRedirect } from "../redirect";
import { setOutsideUser } from "../stats";

export const dynamic = "force-dynamic";

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function originFrom(request: Request): string {
  const env = loadEnv();
  if (env.NEXT_PUBLIC_APP_URL) return env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const host = request.headers.get("x-forwarded-host");
  const proto = request.headers.get("x-forwarded-proto") ?? "https";
  if (host) return `${proto}://${host}`;
  return new URL(request.url).origin;
}

function failureCode(error: unknown): "db" | "failed" | DemoControlError["code"] {
  if (error instanceof DemoControlError) return error.code;
  if (error instanceof Error && /Missing required environment|SUPABASE_|DATABASE_URL/.test(error.message)) return "db";
  return "failed";
}

async function demoGame(gameId: string): Promise<{ game: Game } | { error: ReturnType<typeof failureCode> | "bad-id" | "missing" | "not-demo" }> {
  const parsed = z.string().uuid().safeParse(gameId);
  if (!parsed.success) return { error: "bad-id" };
  try {
    const game = await games.getById(parsed.data);
    if (!game) return { error: "missing" };
    if (!game.is_demo) return { error: "not-demo" };
    return { game };
  } catch (error) {
    return { error: failureCode(error) };
  }
}

export async function POST(request: Request) {
  let env: ReturnType<typeof loadEnv>;
  try {
    env = loadEnv();
  } catch {
    return adminRedirect(request, { error: "failed" });
  }

  if (!originAllowed(request)) {
    return adminRedirect(request, { error: "denied" });
  }

  const form = await request.formData();
  const intent = field(form, "intent");

  if (intent === "unlock") {
    const ip = clientIp(request);
    if (!allowUnlockAttempt(ip)) return adminRedirect(request, { error: "rate-limited" });
    const token = field(form, "token");
    if (!env.ADMIN_TOKEN) return adminRedirect(request, { error: "no-token" });
    if (!tokensMatch(token, env.ADMIN_TOKEN)) return adminRedirect(request, { error: "denied" });
    resetUnlockAttempts(ip);
    return adminRedirect(request, { notice: "unlocked" }, { token: env.ADMIN_TOKEN });
  }

  if (intent === "lock") {
    return adminRedirect(request, {}, { clear: true });
  }

  if (!sessionMatches(readCookie(request, ADMIN_COOKIE), env.ADMIN_TOKEN)) {
    return adminRedirect(request, { error: "locked" });
  }

  if (intent === "outside") {
    try {
      const result = await setOutsideUser(field(form, "playerId"), field(form, "outside") === "true");
      if (result !== "ok") return adminRedirect(request, { error: result });
      return adminRedirect(request, { notice: "outside" });
    } catch (error) {
      return adminRedirect(request, { error: failureCode(error) });
    }
  }

  if (!env.DEMO_MODE) return adminRedirect(request, { error: "demo-off" });

  if (intent === "start") {
    try {
      const game = await createDemoGame(field(form, "name"));
      return adminRedirect(request, { notice: "started", code: game.code });
    } catch (error) {
      return adminRedirect(request, { error: failureCode(error) });
    }
  }

  if (intent === "pay") {
    try {
      const result = await markDemoPaymentsPaid(field(form, "gameId"));
      if (!result.ok) return adminRedirect(request, { error: result.error });
      return adminRedirect(request, { notice: "paid", code: result.code, count: result.marked });
    } catch (error) {
      return adminRedirect(request, { error: failureCode(error) });
    }
  }

  if (intent === "advance" || intent === "leak") {
    const loaded = await demoGame(field(form, "gameId"));
    if ("error" in loaded) return adminRedirect(request, { error: loaded.error });
    const call = intent === "advance" ? advanceDemoGame : leakDemoGame;
    const result = await call(loaded.game, { origin: originFrom(request) });
    if (!result.ok) return adminRedirect(request, { error: result.error });
    return adminRedirect(request, {
      notice: intent === "advance" ? "advanced" : "leak",
      via: result.via,
      code: result.code,
      state: result.state,
      verdict: result.verdict,
      rule: result.ruleId,
      mock: result.mock ? "1" : undefined
    });
  }

  return adminRedirect(request, { error: "failed" });
}
