import {
  webhookEventSchema,
  type WebhookEvent,
  type WebhookEventInsert
} from "../types/database";
import { getDatabaseClient, type DatabaseClient } from "./client";
import { isUniqueViolation } from "./errors";

export interface ClaimWebhookEventInput {
  eventId: string;
  type: string;
  messageId?: string | null;
}

export type ClaimWebhookEventResult =
  | { outcome: "claimed"; event: WebhookEvent }
  | { outcome: "duplicate"; event: WebhookEvent };

async function findExistingWebhookEvent(
  input: ClaimWebhookEventInput,
  client: DatabaseClient
): Promise<WebhookEvent | null> {
  const byEventId = await client.selectOneBy("webhook_events", "event_id", input.eventId);
  if (byEventId !== null) return webhookEventSchema.parse(byEventId);

  if (input.messageId) {
    const byMessageId = await client.selectOneBy("webhook_events", "message_id", input.messageId);
    if (byMessageId !== null) return webhookEventSchema.parse(byMessageId);
  }

  return null;
}

export async function claimWebhookEvent(
  input: ClaimWebhookEventInput,
  client?: DatabaseClient
): Promise<ClaimWebhookEventResult> {
  const db = client ?? getDatabaseClient();
  const insert: WebhookEventInsert = {
    event_id: input.eventId,
    message_id: input.messageId ?? null,
    type: input.type,
    status: "received"
  };

  try {
    const row = await db.insert("webhook_events", insert);
    return { outcome: "claimed", event: webhookEventSchema.parse(row) };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await findExistingWebhookEvent(input, db);
    if (existing) return { outcome: "duplicate", event: existing };
    throw error;
  }
}

export async function markWebhookEventProcessed(eventId: string, client?: DatabaseClient): Promise<WebhookEvent | null> {
  const row = await (client ?? getDatabaseClient()).updateByColumn("webhook_events", "event_id", eventId, {
    status: "processed",
    processed_at: new Date().toISOString()
  });
  return row === null ? null : webhookEventSchema.parse(row);
}

export async function markWebhookEventFailed(eventId: string, client?: DatabaseClient): Promise<WebhookEvent | null> {
  const row = await (client ?? getDatabaseClient()).updateByColumn("webhook_events", "event_id", eventId, {
    status: "failed"
  });
  return row === null ? null : webhookEventSchema.parse(row);
}

export async function getWebhookEvent(eventId: string, client?: DatabaseClient): Promise<WebhookEvent | null> {
  const row = await (client ?? getDatabaseClient()).selectOneBy("webhook_events", "event_id", eventId);
  return row === null ? null : webhookEventSchema.parse(row);
}

export const webhookEvents = {
  claim: claimWebhookEvent,
  getByEventId: getWebhookEvent,
  markProcessed: markWebhookEventProcessed,
  markFailed: markWebhookEventFailed
};
