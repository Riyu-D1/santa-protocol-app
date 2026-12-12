import { NextResponse } from "next/server";
import { erasePersonalDataByPhone } from "@/lib/trust";
import { normalisePhone } from "@/lib/trust";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Data-subject deletion endpoint (GDPR erasure / CCPA deletion). Protected by
 * ADMIN_TOKEN because an unauthenticated endpoint could be used maliciously to
 * delete someone else's data; end users self-serve with the DELETE ME text
 * command, which is self-authenticating (it comes from their own number).
 * This endpoint exists for written requests (email/DPO channel).
 *
 * POST { "handle": "+447700900123" } with Authorization: Bearer <ADMIN_TOKEN>.
 */
export async function POST(request: Request) {
  const token = process.env.ADMIN_TOKEN;
  if (!token) return NextResponse.json({ ok: false, error: "not_configured" }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${token}`) {
    return NextResponse.json({ ok: false, error: "unauthorised" }, { status: 401 });
  }

  let body: { handle?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }
  if (typeof body.handle !== "string" || body.handle.trim().length < 7) {
    return NextResponse.json({ ok: false, error: "handle_required" }, { status: 400 });
  }

  const result = await erasePersonalDataByPhone(normalisePhone(body.handle));
  return NextResponse.json({ ok: true, ...result });
}
