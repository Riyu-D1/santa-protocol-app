import { handleWebhookRequest } from "@/lib/messaging/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production" && process.env.FAKE_PROVIDER_HTTP !== "true") {
    return new Response("not found", { status: 404 });
  }
  return handleWebhookRequest("fake", request);
}
