import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { closeDuePolls, recoverOpenGames } from "@/lib/agents/conductor";
import { runDueJobs } from "@/lib/jobs";
import "@/lib/jobs/handlers";
import { flushOutbox as flushLegacyOutbox } from "@/lib/linq/outbound";
import { reprocessStaleWebhookEvents } from "@/lib/linq/reaper";
import { createConductorJobIntegration } from "@/lib/agents/conductor/messaging-runtime";
import { runMessagingJobs } from "@/lib/messaging/jobs";
import { getMessagingRuntime } from "@/lib/messaging/runtime";
import { purgeExpiredPersonalData, runRetentionSweep } from "@/lib/trust";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

async function settled<T>(task: () => Promise<T>): Promise<{ result?: T; error?: string }> {
  try {
    return { result: await task() };
  } catch (error) {
    return { error: errorName(error) };
  }
}

async function ensureDailyRetentionTask(store: ReturnType<typeof getMessagingRuntime>["store"], now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  return store.insertScheduledTask({
    id: randomUUID(),
    kind: "retention.sweep",
    runAt: `${day}T00:00:00.000Z`,
    status: "queued",
    dedupeKey: `retention.sweep:${day}`,
    payload: {},
    attempts: 0,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString()
  });
}

async function run(request: Request) {
  if (!authorised(request)) return NextResponse.json({ ok: false, error: "unauthorised" }, { status: 401 });

  const runtime = getMessagingRuntime();
  const started = Date.now();
  const retentionSchedule = await settled(() => ensureDailyRetentionTask(runtime.store));
  const [messaging, legacyOutbox, legacyJobs, closedPolls, recoveredOpenGames, webhookReaper, purge] = await Promise.all([
    settled(() => {
      const integration = createConductorJobIntegration(runtime.provider, runtime.store, {
        "retention.sweep": async () => {
          await runRetentionSweep();
        }
      });
      return runMessagingJobs({
        store: runtime.store,
        provider: runtime.provider,
        batchSize: 25,
        deadlineMs: 45_000,
        processInbound: integration.processInbound,
        handleScheduledTask: integration.handleScheduledTask
      });
    }),
    settled(() => flushLegacyOutbox({ limit: 30 })),
    settled(() => runDueJobs()),
    settled(() => closeDuePolls()),
    settled(() => recoverOpenGames()),
    settled(() => reprocessStaleWebhookEvents()),
    settled(() => purgeExpiredPersonalData())
  ]);

  const parts = { retentionSchedule, messaging, legacyOutbox, legacyJobs, closedPolls, recoveredOpenGames, webhookReaper, purge };
  const errors = Object.fromEntries(Object.entries(parts).flatMap(([key, value]) => value.error ? [[key, value.error]] : []));
  return NextResponse.json({
    ok: Object.keys(errors).length === 0,
    durationMs: Date.now() - started,
    counts: Object.fromEntries(Object.entries(parts).map(([key, value]) => [key, value.result ?? null])),
    ...(Object.keys(errors).length > 0 ? { errors } : {})
  }, { status: Object.keys(errors).length === 0 ? 200 : 207 });
}

export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}
