import { NextResponse } from "next/server";
import { normaliseHandle, performDeleteMe } from "@/lib/trust";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Data-subject deletion endpoint (GDPR erasure / CCPA deletion) for written
 * requests (email/DPO channel). Protected by ADMIN_TOKEN because an
 * unauthenticated endpoint would let anyone erase someone else's data; end
 * users self-serve with the DELETE ME text command, which is
 * self-authenticating (it comes from their own number).
 *
 * POST { "handle": "+447700900123" } with Authorization: Bearer <ADMIN_TOKEN>.
 * Mirrors DELETE ME semantics: refused with 409 while the player is still
 * active in a game — have them text LEAVE first (spec 2.2).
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
  if (typeof body.handle !== "string" || body.handle.trim().length < 5) {
    return NextResponse.json({ ok: false, error: "handle_required" }, { status: 400 });
  }

  try {
    const result = await performDeleteMe(normaliseHandle(body.handle));
    if (result.outcome === "must_leave_first") {
      return NextResponse.json({ ok: false, error: "active_in_game", activeGames: result.activeGames }, { status: 409 });
    }
    return NextResponse.json({ ok: true, outcome: result.outcome });
  } catch (error) {
    console.error("[trust] admin deletion failed", { error: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ ok: false, error: "erasure_failed" }, { status: 500 });
  }
}
