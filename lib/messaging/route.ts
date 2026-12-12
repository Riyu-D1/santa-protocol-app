import { after, NextResponse } from "next/server";
import { runMessagingJobs } from "./jobs";
import { createFinalMessagingProvider } from "./registry";
import { getMessagingRuntime, type MessagingRuntime } from "./runtime";
import { handleProviderWebhook } from "./webhook-final";
import type { MessagingProviderName } from "./types";

export async function handleWebhookRequest(
  providerName: Extract<MessagingProviderName, "linq" | "twilio" | "fake">,
  request: Request,
  runtime: MessagingRuntime = getMessagingRuntime(),
  schedule: typeof after = after
): Promise<Response> {
  const provider = runtime.provider.name === providerName ? runtime.provider : createFinalMessagingProvider(providerName);
  const rawBody = await request.text();
  const result = await handleProviderWebhook(provider, runtime.store, {
    rawBody,
    headers: request.headers,
    url: request.url
  });

  if (result.status === 200 && result.acceptedEvents > 0) {
    schedule(async () => {
      await runMessagingJobs({
        store: runtime.store,
        provider,
        batchSize: 5,
        deadlineMs: 10_000
      });
    });
  }

  if (providerName === "twilio" && result.status === 200) {
    return new Response("<Response/>", { status: 200, headers: { "Content-Type": "text/xml" } });
  }
  return NextResponse.json(result.body, { status: result.status });
}
