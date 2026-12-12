import { NextResponse } from "next/server";
import { giftScoutInputSchema } from "@/lib/agents/giftscout/luxor/input";
import { runGiftScoutInSandbox } from "@/lib/agents/giftscout/luxor";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 55;

const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 60_000;
const buckets = new Map<string, number[]>();

function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "local";
}

function consumeRateLimit(key: string, now = Date.now()): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const earliest = now - RATE_WINDOW_MS;
  const recent = (buckets.get(key) ?? []).filter((timestamp) => timestamp > earliest);
  if (recent.length >= RATE_LIMIT) {
    buckets.set(key, recent);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((recent[0] + RATE_WINDOW_MS - now) / 1000))
    };
  }

  recent.push(now);
  buckets.set(key, recent);
  if (buckets.size > 500) {
    for (const [bucketKey, timestamps] of buckets) {
      const active = timestamps.filter((timestamp) => timestamp > earliest);
      if (active.length === 0) buckets.delete(bucketKey);
      else buckets.set(bucketKey, active);
    }
  }
  return { allowed: true, remaining: RATE_LIMIT - recent.length, retryAfterSeconds: 0 };
}

export function resetLuxorRateLimitForTests(): void {
  buckets.clear();
}

function rateHeaders(rate: { remaining: number; retryAfterSeconds: number }): HeadersInit {
  const headers: HeadersInit = {
    "cache-control": "no-store",
    "ratelimit-limit": String(RATE_LIMIT),
    "ratelimit-remaining": String(rate.remaining)
  };
  if (rate.retryAfterSeconds > 0) headers["retry-after"] = String(rate.retryAfterSeconds);
  return headers;
}

export async function POST(request: Request) {
  const rate = consumeRateLimit(clientKey(request));
  if (!rate.allowed) {
    return NextResponse.json(
      { error: { code: "RATE_LIMITED", message: "Too many Gift Scout runs. Try again shortly." } },
      { status: 429, headers: rateHeaders(rate) }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_JSON", message: "Send a JSON body with wish, budget and currency." } },
      { status: 400, headers: rateHeaders(rate) }
    );
  }

  const parsed = giftScoutInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_INPUT",
          message: "Wish must be 300 characters or fewer, budget 1-500, currency GBP, USD or EUR.",
          issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }))
        }
      },
      { status: 400, headers: rateHeaders(rate) }
    );
  }

  try {
    const result = await runGiftScoutInSandbox(parsed.data);
    return NextResponse.json(result, { status: 200, headers: rateHeaders(rate) });
  } catch {
    return NextResponse.json(
      { error: { code: "GIFT_SCOUT_UNAVAILABLE", message: "Gift Scout could not complete safely." } },
      { status: 500, headers: rateHeaders(rate) }
    );
  }
}
