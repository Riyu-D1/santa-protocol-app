import { NextResponse } from "next/server";
import { handleWebhookRequest } from "@/lib/messaging/route";
import { finalMessagingProviderName } from "@/lib/messaging/registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Backwards-compatible generic webhook alias. New deployments should point
 * providers at /api/webhooks/<provider>; this alias keeps an already registered
 * URL on the same fast-ack durable path instead of the removed inline handler.
 */
export async function POST(request: Request) {
  const provider = finalMessagingProviderName();
  if (provider === "console") {
    return NextResponse.json({ ok: false, error: "webhook_provider_not_configured" }, { status: 404 });
  }
  return handleWebhookRequest(provider, request);
}
