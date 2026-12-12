import { NextResponse } from "next/server";
import { handleEvent } from "@/lib/agents/conductor";
import { conductorReply, mockConductorReply, type AiReplyInput, type AiReplyResult } from "@/lib/agents/conductor/ai-reply";
import { games, players } from "@/lib/db";
import { MockMemoryDatabaseClient } from "@/lib/linq/testing/memory-db";
import type { OutboundIntent } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const WINDOW_MS = 60_000;
const LIMIT = 12;
const hits = new Map<string, number[]>();

type ReplyFn = (input: AiReplyInput) => Promise<AiReplyResult>;

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

async function replySafely(input: AiReplyInput): Promise<AiReplyResult> {
  try {
    return await conductorReply(input);
  } catch {
    return mockConductorReply(input);
  }
}

function consumeRateLimit(key: string, now = Date.now()): RateLimitResult {
  const earliest = now - WINDOW_MS;
  const recent = (hits.get(key) ?? []).filter((at) => at > earliest);
  if (recent.length >= LIMIT) {
    hits.set(key, recent);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((recent[0] + WINDOW_MS - now) / 1000))
    };
  }

  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 500) {
    for (const [bucketKey, timestamps] of hits) {
      const active = timestamps.filter((at) => at > earliest);
      if (active.length === 0) hits.delete(bucketKey);
      else hits.set(bucketKey, active);
    }
  }
  return { allowed: true, remaining: LIMIT - recent.length, retryAfterSeconds: 0 };
}

export function rateLimitAllows(key: string, now = Date.now()): boolean {
  return consumeRateLimit(key, now).allowed;
}

export function resetBrainRateLimitForTests(): void {
  hits.clear();
}

function rateHeaders(rate: RateLimitResult): HeadersInit {
  const headers: HeadersInit = {
    "cache-control": "no-store",
    "ratelimit-limit": String(LIMIT),
    "ratelimit-remaining": String(rate.remaining)
  };
  if (rate.retryAfterSeconds > 0) headers["retry-after"] = String(rate.retryAfterSeconds);
  return headers;
}

export async function runBrainSandbox(message: string, reply: ReplyFn = replySafely) {
  const db = new MockMemoryDatabaseClient();
  const game = await games.create(
    {
      code: "BRAIN",
      name: "MOCK brain sandbox",
      state: "OPEN",
      group_chat_id: "mock-brain-group",
      is_demo: true
    },
    db
  );
  const sender = await players.create(
    {
      game_id: game.id,
      handle: "MOCK:brain-sandbox",
      display_name: "MOCK Brain Elf",
      dm_chat_id: "mock-brain-dm",
      state: "CONSENTED",
      joined_via: "manual",
      is_outside_user: false
    },
    db
  );
  const outbound: OutboundIntent[] = [];
  const telemetry: AiReplyResult["telemetry"][] = [];

  await handleEvent(
    {
      type: "group.message",
      game_id: game.id,
      chat_id: "mock-brain-group",
      sender_player_id: sender.id,
      text: message
    },
    {
      db,
      reply,
      onTelemetry: (item) => telemetry.push(item),
      outboundSend: async (intent) => {
        outbound.push(intent);
        return { status: "sent" as const, messageId: "MOCK:not-sent" };
      }
    }
  );

  const text = outbound.flatMap((intent) => intent.parts).find((part) => part.type === "text")?.value ?? "";
  return {
    reply: text,
    wouldReply: outbound.length > 0,
    sandbox: "MOCK" as const,
    ai: telemetry[0]
      ? {
          provider: telemetry[0].provider,
          model: telemetry[0].model,
          latencyMs: telemetry[0].latencyMs,
          tokensPerSec: telemetry[0].tokensPerSec
        }
      : null
  };
}

function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "anonymous";
}

export async function POST(request: Request) {
  const rate = consumeRateLimit(clientKey(request));
  if (!rate.allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: rateHeaders(rate) });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400, headers: rateHeaders(rate) });
  }
  const message = typeof body === "object" && body !== null && "message" in body ? (body as { message?: unknown }).message : null;
  if (typeof message !== "string" || !message.trim() || message.length > 1000) {
    return NextResponse.json({ error: "message_required" }, { status: 400, headers: rateHeaders(rate) });
  }

  try {
    return NextResponse.json(await runBrainSandbox(message.trim()), { headers: rateHeaders(rate) });
  } catch {
    return NextResponse.json({ error: "brain_unavailable" }, { status: 503, headers: rateHeaders(rate) });
  }
}
