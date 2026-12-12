import { NextResponse } from "next/server";
import { handleMessagingWebhook } from "@/lib/messaging/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const result = await handleMessagingWebhook(
    { rawBody, headers: request.headers, url: request.url },
    { processInline: true }
  );
  if (result.status === 200 && result.body.provider === "twilio") {
    return new Response("<Response/>", {
      status: 200,
      headers: { "Content-Type": "text/xml" }
    });
  }
  return NextResponse.json(result.body, { status: result.status });
}
