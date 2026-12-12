import { inboundJobForEvent } from "./jobs";
import type { MessagingStore } from "./store";
import { MessagingWebhookError, type MessagingProvider } from "./types";

export interface ProviderWebhookInput {
  rawBody: string;
  headers: Pick<Headers, "get">;
  url?: string;
}

export interface ProviderWebhookResult {
  status: number;
  body: Record<string, unknown>;
  acceptedEvents: number;
}

export async function handleProviderWebhook(
  provider: MessagingProvider,
  store: MessagingStore,
  input: ProviderWebhookInput
): Promise<ProviderWebhookResult> {
  let events;
  try {
    events = await provider.verifyWebhook(input.rawBody, input.headers, input.url);
  } catch (error) {
    if (error instanceof MessagingWebhookError) {
      return { status: error.status, body: { ok: false, error: error.reason }, acceptedEvents: 0 };
    }
    throw error;
  }

  let accepted = 0;
  let duplicates = 0;
  const now = new Date();
  for (const [index, event] of events.entries()) {
    const claim = await store.claimWebhookEvent({
      eventId: event.providerEventId,
      messageId: event.providerMessageId,
      type: event.type
    });
    if (claim === "duplicate") {
      duplicates += 1;
      continue;
    }
    const inserted = await store.insertInboundJob(inboundJobForEvent(event, index, now));
    if (inserted === "inserted") accepted += 1;
    else duplicates += 1;
  }

  return {
    status: 200,
    body: { ok: true, accepted, duplicate: duplicates > 0, duplicates },
    acceptedEvents: accepted
  };
}
