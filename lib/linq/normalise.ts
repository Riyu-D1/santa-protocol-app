import type { EventMedia } from "../types";

export interface CodedJoinCommand {
  code: string;
  refCode?: string;
  bare?: false;
}

export interface BareJoinCommand {
  code: null;
  bare: true;
  refCode?: undefined;
}

export type JoinCommand = CodedJoinCommand | BareJoinCommand;

export interface NormalisedMessageEvent {
  kind: "message";
  eventType: string;
  eventId?: string;
  messageId: string;
  chatId: string;
  isGroup: boolean;
  senderHandle: string;
  text: string;
  media: EventMedia[];
}

export interface NormalisedPollVoteEvent {
  kind: "poll.vote";
  eventType: "poll.vote.added" | "poll.vote.removed";
  pollMessageId: string;
  optionId: string;
  senderHandle: string;
  op: "add" | "remove";
}

export interface NormalisedPaymentEvent {
  kind: "payment";
  eventType: "payment.succeeded" | "payment.canceled" | "payment.expired";
  paymentRequestId: string;
  status: string;
}

export interface IgnoredWebhookEvent {
  kind: "ignored";
  eventType: string;
}

export type NormalisedWebhookEvent =
  | NormalisedMessageEvent
  | NormalisedPollVoteEvent
  | NormalisedPaymentEvent
  | IgnoredWebhookEvent;

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function mediaKind(mime: string): string {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "file";
}

export function parseJoinText(text: string): JoinCommand | null {
  if (/^\s*(?:join|start)\s*$/i.test(text)) return { code: null, bare: true };
  const match = /^\s*join\s+([a-z0-9-]+)(?:\s+([a-z0-9_-]+))?\s*$/i.exec(text);
  if (!match) return null;
  return {
    code: match[1].toUpperCase(),
    refCode: match[2]?.trim() || undefined
  };
}

export function isStopOrLeaveText(text: string): boolean {
  return /^\s*(stop|leave)\s*$/i.test(text);
}

function normaliseMessage(payload: Record<string, unknown>): NormalisedMessageEvent {
  const data = record(payload.data);
  const chat = record(data.chat);
  const sender = record(data.sender_handle);
  const parts = Array.isArray(data.parts) ? data.parts : [];
  const textParts: string[] = [];
  const media: EventMedia[] = [];

  for (const rawPart of parts) {
    const part = record(rawPart);
    if (part.type === "text" && typeof part.value === "string") textParts.push(part.value);
    if (part.type === "media" && typeof part.url === "string") {
      const mime = stringValue(part.mime_type) || "application/octet-stream";
      media.push({ url: part.url, mime, kind: mediaKind(mime) });
    }
  }

  return {
    kind: "message",
    eventType: stringValue(payload.event_type),
    eventId: stringValue(payload.event_id) || undefined,
    messageId: stringValue(data.id),
    chatId: stringValue(chat.id),
    isGroup: chat.is_group === true,
    senderHandle: stringValue(sender.handle),
    text: textParts.join("\n"),
    media
  };
}

function normalisePollVote(payload: Record<string, unknown>): NormalisedPollVoteEvent {
  const data = record(payload.data);
  const sender = record(data.sender_handle);
  const eventType = stringValue(payload.event_type);
  return {
    kind: "poll.vote",
    eventType: eventType === "poll.vote.removed" ? "poll.vote.removed" : "poll.vote.added",
    pollMessageId: stringValue(data.message_id),
    optionId: stringValue(data.option_id),
    senderHandle: stringValue(sender.handle),
    op: eventType === "poll.vote.removed" ? "remove" : "add"
  };
}

function normalisePayment(payload: Record<string, unknown>): NormalisedPaymentEvent {
  const data = record(payload.data);
  const eventType = stringValue(payload.event_type);
  return {
    kind: "payment",
    eventType:
      eventType === "payment.canceled" ? "payment.canceled" : eventType === "payment.expired" ? "payment.expired" : "payment.succeeded",
    paymentRequestId: stringValue(data.id),
    status: stringValue(data.status) || "succeeded"
  };
}

export function normaliseWebhookPayload(payload: unknown): NormalisedWebhookEvent {
  const envelope = record(payload);
  const eventType = stringValue(envelope.event_type);

  if (eventType === "message.received") return normaliseMessage(envelope);
  if (eventType === "poll.vote.added" || eventType === "poll.vote.removed") return normalisePollVote(envelope);
  if (eventType === "payment.succeeded" || eventType === "payment.canceled" || eventType === "payment.expired") {
    return normalisePayment(envelope);
  }
  return { kind: "ignored", eventType };
}

export function inboundMessageIdForDedupe(payload: unknown): string | null {
  const envelope = record(payload);
  if (stringValue(envelope.event_type) !== "message.received") return null;
  const messageId = stringValue(record(envelope.data).id);
  return messageId || null;
}
