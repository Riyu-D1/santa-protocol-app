import { NextResponse } from "next/server";
import { closeDuePolls, recoverOpenGames } from "@/lib/agents/conductor";
import { flushOutbox } from "@/lib/linq/outbound";
import { runDueJobs } from "@/lib/jobs";
import "@/lib/jobs/handlers";
import { reprocessStaleWebhookEvents } from "@/lib/linq/reaper";
import { purgeExpiredPersonalData } from "@/lib/trust";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "cron_not_configured" }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "unauthorised" }, { status: 401 });
  }

  // Cron is only the sweep backstop: everything here also runs event-driven.
  const [closedPolls, recoveredOpenGames, outbox, jobs, webhookReaper, purge] = await Promise.all([
    closeDuePolls(),
    recoverOpenGames(),
    flushOutbox({ limit: 30 }),
    runDueJobs(),
    reprocessStaleWebhookEvents(),
    purgeExpiredPersonalData().catch((error) => {
      console.error("[trust] purge sweep failed", { error: error instanceof Error ? error.name : "unknown" });
      return null;
    })
  ]);
  return NextResponse.json({ ok: true, closedPolls, recoveredOpenGames, outbox, jobs, webhookReaper, purge });
}
