import { loadEnv } from "@/lib/config/env";
import { createDemoGame, DemoControlError } from "../demo-game";
import { ADMIN_COOKIE, readCookie, sessionMatches, tokensMatch } from "../auth";
import { allowUnlockAttempt, clientIp, originAllowed, resetUnlockAttempts } from "../rate-limit";
import { adminRedirect } from "../redirect";
import { retryFailedJobs, setOutsideUser } from "../stats";
import { runRetentionSweep } from "@/lib/trust";

export const dynamic = "force-dynamic";

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function failureCode(error: unknown): "db" | "failed" | DemoControlError["code"] {
  if (error instanceof DemoControlError) return error.code;
  if (error instanceof Error && /Missing required environment|SUPABASE_|DATABASE_URL/.test(error.message)) return "db";
  return "failed";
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
    if (!(await allowUnlockAttempt(ip))) return adminRedirect(request, { error: "rate-limited" });
    const token = field(form, "token");
    if (!env.ADMIN_TOKEN) return adminRedirect(request, { error: "no-token" });
    if (!tokensMatch(token, env.ADMIN_TOKEN)) return adminRedirect(request, { error: "denied" });
    await resetUnlockAttempts(ip);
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

  if (intent === "retention") {
    try {
      await runRetentionSweep();
      return adminRedirect(request, { notice: "retention" });
    } catch (error) {
      return adminRedirect(request, { error: failureCode(error) });
    }
  }

  if (intent === "retry-failed") {
    try {
      const count = await retryFailedJobs();
      return adminRedirect(request, { notice: "retried", count });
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

  return adminRedirect(request, { error: "failed" });
}
