import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { loadEnv } from "@/lib/config/env";
import { TreasurerError, type TreasurerErrorCode } from "@/lib/agents/treasurer/errors";

function presentedSecret(request: Request): string | null {
  const authorization = request.headers.get("authorization");
  if (authorization) {
    const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
    if (match?.[1]) return match[1].trim();
  }
  const header = request.headers.get("x-admin-token");
  return header?.trim() || null;
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}


/** Payment routes are experimental and disappear entirely unless explicitly enabled. */
export function paymentFeatureGate(): NextResponse | null {
  let enabled = false;
  try {
    enabled = loadEnv().FEATURE_POT_PAYMENTS;
  } catch {
    enabled = false;
  }
  return enabled ? null : NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
}

/** Admin or cron gate. Returns a response when the caller must stop. */
export function adminGate(request: Request): NextResponse | null {
  let adminToken: string | undefined;
  let cronSecret: string | undefined;
  try {
    const env = loadEnv();
    adminToken = env.ADMIN_TOKEN;
    cronSecret = env.CRON_SECRET;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid environment configuration" }, { status: 500 });
  }

  const allowed = [adminToken, cronSecret].filter((value): value is string => Boolean(value));
  if (allowed.length === 0) {
    return NextResponse.json(
      { ok: false, error: "ADMIN_TOKEN or CRON_SECRET is not configured" },
      { status: 503 }
    );
  }
  const presented = presentedSecret(request);
  if (!presented || !allowed.some((secret) => safeEqual(secret, presented))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

const statusByCode: Partial<Record<TreasurerErrorCode, number>> = {
  PAYMENT_NOT_FOUND: 404,
  GAME_NOT_FOUND: 404,
  DEMO_MODE_REQUIRED: 403,
  REFUSING_REAL_PAYMENT: 409,
  PAYMENT_NOT_REQUESTED: 409,
  PAYMENT_MISMATCH: 409
};

export function treasurerErrorResponse(error: unknown): NextResponse {
  if (error instanceof TreasurerError) {
    return NextResponse.json(
      { ok: false, error: error.message, code: error.code },
      { status: statusByCode[error.code] ?? 400 }
    );
  }
  console.error("treasurer request failed", error instanceof Error ? error.name : "unknown");
  return NextResponse.json({ ok: false, error: "Payment helper failed" }, { status: 500 });
}
