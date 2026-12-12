import { createHash } from "node:crypto";
import type { EventMedia, OutboundEffect, OutboundExperience, OutboundPart } from "../types";

export type MessagingProviderName = "linq" | "twilio" | "fake";

export class MessagingProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = "MessagingProviderError";
  }
}

export interface MessagingRecipient {
  handle: string;
  displayName?: string;
}

export interface MessagingCapabilities {
  nativeGroups: boolean;
  nativePolls: boolean;
  fanoutGroups: boolean;
}

export interface MessagingSendInput {
  gameId?: string;
  chatId?: string;
  to?: string;
  parts: OutboundPart[];
  effect?: OutboundEffect;
  experience?: OutboundExperience;
  idempotencyKey: string;
}

export interface MessagingSendResult {
  messageId: string;
  chatId?: string;
}

export interface CreateMessagingGroupInput {
  gameId: string;
  code: string;
  recipients: MessagingRecipient[];
  openingText: string;
  idempotencyKey: string;
}

export interface CreateMessagingGroupResult {
  groupId: string;
  messageId?: string;
  fanout: boolean;
}

export interface SendMessagingGroupInput extends MessagingSendInput {
  groupId: string;
  code?: string;
  recipients?: MessagingRecipient[];
  senderHandle?: string;
  senderDisplayName?: string;
}

export interface SendMessagingPollInput {
  gameId?: string;
  chatId: string;
  code?: string;
  question: string;
  options: string[];
  recipients?: MessagingRecipient[];
  includeQuestion?: boolean;
  idempotencyKey: string;
}

export interface SendMessagingPollResult {
  messageId: string;
  optionIds: string[];
  mode: "native" | "numbered-text";
}

export interface MessagingWebhookInput {
  rawBody: string;
  headers: Pick<Headers, "get">;
  url?: string;
}

export type MessagingWebhookVerification =
  | { ok: true; eventId: string }
  | { ok: false; reason: string };

export interface NormalizedMessageEvent {
  kind: "message";
  provider: MessagingProviderName;
  eventType: string;
  eventId?: string;
  messageId: string;
  chatId: string;
  isGroup: boolean;
  senderHandle: string;
  recipientHandle?: string;
  text: string;
  media: EventMedia[];
}

export interface NormalizedPollVoteEvent {
  kind: "poll.vote";
  provider: MessagingProviderName;
  eventType: "poll.vote.added" | "poll.vote.removed";
  pollMessageId: string;
  optionId: string;
  senderHandle: string;
  op: "add" | "remove";
}

export interface NormalizedPaymentEvent {
  kind: "payment";
  provider: MessagingProviderName;
  eventType: "payment.succeeded" | "payment.canceled" | "payment.expired";
  paymentRequestId: string;
  status: string;
}

export interface IgnoredInboundEvent {
  kind: "ignored";
  provider: MessagingProviderName;
  eventType: string;
}

export type NormalizedInboundEvent =
  | NormalizedMessageEvent
  | NormalizedPollVoteEvent
  | NormalizedPaymentEvent
  | IgnoredInboundEvent;

export interface MessagingProvider {
  name: MessagingProviderName;
  capabilities: MessagingCapabilities;
  senderNumbers(): string[];
  sendDirect(input: MessagingSendInput): Promise<MessagingSendResult>;
  createGroup(input: CreateMessagingGroupInput): Promise<CreateMessagingGroupResult>;
  sendGroup(input: SendMessagingGroupInput): Promise<MessagingSendResult>;
  sendPoll(input: SendMessagingPollInput): Promise<SendMessagingPollResult>;
  getPoll?(pollMessageId: string): Promise<Array<{ option_id: string; votes: number }>>;
  verifyWebhook(input: MessagingWebhookInput): Promise<MessagingWebhookVerification> | MessagingWebhookVerification;
  parseInbound(input: MessagingWebhookInput): Promise<NormalizedInboundEvent> | NormalizedInboundEvent;
}

export function textFromMessagingParts(parts: OutboundPart[]): string {
  return parts
    .filter((part) => (part.type === "text" || part.type === "link") && typeof part.value === "string")
    .map((part) => part.value)
    .join("\n");
}

export function fanoutPrefix(code?: string, senderName?: string): string {
  const label = code ? `[Santa · ${code}]` : "[Santa]";
  return senderName ? `${label} ${senderName}: ` : `${label} `;
}

export function numberedPollText(question: string, options: string[], includeQuestion = true): string {
  return [
    ...(includeQuestion ? [question] : []),
    ...options.map((option, index) => `${index + 1}. ${option}`),
    "Reply with the number of your choice."
  ].join("\n");
}

export function stickySenderNumber(numbers: string[], stickyKey: string): string | undefined {
  if (numbers.length === 0) return undefined;
  if (numbers.length === 1) return numbers[0];
  const digest = createHash("sha256").update(stickyKey).digest();
  return numbers[digest[0] % numbers.length];
}

export function parseNumberPool(...values: Array<string | undefined>): string[] {
  return [...new Set(values.flatMap((value) => (value ?? "").split(",")).map((value) => value.trim()).filter(Boolean))];
}

export function messagingProviderName(source: Record<string, string | undefined> = process.env): MessagingProviderName {
  const value = source.MESSAGING_PROVIDER?.trim().toLowerCase() || "linq";
  if (value === "linq" || value === "twilio" || value === "fake") return value;
  throw new Error(`Unsupported MESSAGING_PROVIDER: ${value}`);
}
