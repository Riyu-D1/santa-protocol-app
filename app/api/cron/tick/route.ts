import { NextResponse } from "next/server";
import { closeDuePolls, recoverOpenGames } from "@/lib/agents/conductor";
import { flushOutbox } from "@/lib/linq/outbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "cron_not_configured" }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "unauthorised" }, { status: 401 });
  }

  const [closedPolls, recoveredOpenGames, outbox] = await Promise.all([
    closeDuePolls(),
    recoverOpenGames(),
    flushOutbox({ limit: 30 })
  ]);
  return NextResponse.json({ ok: true, closedPolls, recoveredOpenGames, outbox });
}
