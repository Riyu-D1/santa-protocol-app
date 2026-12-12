import { NextResponse } from "next/server";
import { getFakeMessagingProvider } from "@/lib/messaging";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function authorised(request: Request): boolean {
  const secret = process.env.FAKE_WEBHOOK_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  return request.headers.get("x-fake-messaging-secret") === secret;
}

function unavailable() {
  return NextResponse.json({ ok: false, error: "fake_provider_not_selected" }, { status: 404 });
}

export async function GET(request: Request) {
  if (!authorised(request)) return NextResponse.json({ ok: false, error: "unauthorised" }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, messages: getFakeMessagingProvider().sent });
  } catch {
    return unavailable();
  }
}

export async function DELETE(request: Request) {
  if (!authorised(request)) return NextResponse.json({ ok: false, error: "unauthorised" }, { status: 401 });
  try {
    getFakeMessagingProvider().reset();
    return NextResponse.json({ ok: true });
  } catch {
    return unavailable();
  }
}
