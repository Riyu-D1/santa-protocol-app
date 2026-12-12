import { NextResponse } from "next/server";
import { loadEnv } from "@/lib/config/env";
import { readProvidedToken, tokensMatch } from "@/app/admin/auth";
import { createDemoGame, DemoControlError } from "./create-demo-game";

export const dynamic = "force-dynamic";

function json(body: object, status: number) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  let env: ReturnType<typeof loadEnv>;
  try {
    env = loadEnv();
  } catch {
    return json({ ok: false, error: "Environment configuration is invalid." }, 503);
  }

  if (!env.ADMIN_TOKEN) return json({ ok: false, error: "Admin token is not configured." }, 503);
  const provided = readProvidedToken(request);
  if (!provided || !tokensMatch(provided, env.ADMIN_TOKEN)) {
    return json({ ok: false, error: "Admin token does not match." }, 401);
  }
  if (!env.DEMO_MODE) return json({ ok: false, error: "Demo mode is off." }, 403);

  let name: unknown;
  try {
    const body: unknown = await request.json();
    name = body && typeof body === "object" && "name" in body ? body.name : undefined;
  } catch {
    name = undefined;
  }

  try {
    const game = await createDemoGame(name);
    return json(
      {
        ok: true,
        label: "DEMO",
        game: {
          id: game.id,
          code: game.code,
          name: game.name,
          state: game.state,
          isDemo: game.is_demo
        }
      },
      200
    );
  } catch (error) {
    if (error instanceof DemoControlError && error.code === "demo-off") {
      return json({ ok: false, error: "Demo mode is off." }, 403);
    }
    const missingDatabase =
      error instanceof Error && /Missing required environment|SUPABASE_|DATABASE_URL/.test(error.message);
    return json(
      { ok: false, error: missingDatabase ? "Database is not configured." : "Could not start a demo game." },
      missingDatabase ? 503 : 500
    );
  }
}
