import { normaliseHandle as canonicalNormaliseHandle, maskHandle as canonicalMaskHandle } from "../trust/handles";

export type MessagingProviderName = "linq" | "twilio" | "fake" | "console";

export interface MessagingCapabilities {
  groups: boolean;
  polls: boolean;
  effects: boolean;
  richCards: boolean;
  maxGroupSize: number;
  perMinuteLimit: number;
  perDayLimit: number;
}

export interface InboundMedia {
  url: string;
  mime: string;
  kind: string;
}

export interface InboundEvent {
  type: "message.received";
  provider: MessagingProviderName;
  providerEventId: string;
  providerMessageId?: string;
  group: boolean;
  chatRef?: string;
  senderHandle: string;
  recipientHandle?: string;
  text: string;
  media: InboundMedia[];
  rawPayload?: unknown;
}

export interface MessagingSendResult {
  providerMessageId: string;
  chatRef?: string;
}

export interface CreateGroupInput {
  gameId: string;
  title: string;
  recipients: string[];
  openingText: string;
  idempotencyKey: string;
}

export interface CreateGroupResult {
  groupRef: string;
  providerMessageId?: string;
}

export interface CreatePollInput {
  chatRef: string;
  question: string;
  options: string[];
  idempotencyKey: string;
}

export interface CreatePollResult {
  providerMessageId: string;
  optionIds: string[];
  mode: "native" | "numbered-text";
}

export class MessagingWebhookError extends Error {
  constructor(
    message: string,
    readonly reason: string,
    readonly status = 401
  ) {
    super(message);
    this.name = "MessagingWebhookError";
  }
}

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

export interface MessagingProvider {
  name: MessagingProviderName;
  capabilities: MessagingCapabilities;
  normaliseHandle(handle: string): string;
  sendText(to: string, text: string, idempotencyKey: string, options?: { gameId?: string }): Promise<MessagingSendResult>;
  createGroup?(input: CreateGroupInput): Promise<CreateGroupResult>;
  addToGroup?(groupRef: string, handle: string, idempotencyKey: string): Promise<void>;
  sendToGroup?(groupRef: string, text: string, idempotencyKey: string): Promise<MessagingSendResult>;
  createPoll?(input: CreatePollInput): Promise<CreatePollResult>;
  verifyWebhook(rawBody: string, headers: Pick<Headers, "get">, url?: string): Promise<InboundEvent[]> | InboundEvent[];
}

export function normaliseHandle(handle: string): string {
  return canonicalNormaliseHandle(handle);
}

export function maskHandle(handle: string): string {
  return canonicalMaskHandle(handle);
}
