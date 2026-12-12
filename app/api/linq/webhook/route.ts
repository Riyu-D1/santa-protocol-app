import { after, NextResponse } from "next/server";
import { handleLinqWebhook } from "@/lib/linq/webhook";
import { runDueJobs } from "@/lib/jobs";
import "@/lib/jobs/handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const rawBody = await request.text();
  // Verify the signature, dedupe by event id and answer 200 fast. The payload
  // is processed in `after` (async, still before the serverless instance freezes)
  // so a slow or failing downstream never holds the webhook response open; the
  // sweeper re-runs anything that gets stuck. Replays are deduped by event id.
  const result = await handleLinqWebhook(rawBody, request.headers, {
    schedule: (task) => {
      after(async () => {
        await task();
        // Drain anything due in the same invocation: jobs enqueued by this
        // webhook (auto-start, poll close) don't wait for the cron sweep.
        await runDueJobs().catch(() => {});
      });
    }
  });
  return NextResponse.json(result.body, { status: result.status });
}
