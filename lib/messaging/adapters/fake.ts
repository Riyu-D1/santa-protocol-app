import { randomUUID } from "node:crypto";
import {
  MessagingWebhookError,
  normaliseHandle,
  type CreateGroupInput,
  type CreatePollInput,
  type InboundEvent,
  type MessagingCapabilities,
  type MessagingProvider
} from "../types";

export interface FakeSentMessage {
  kind: "direct" | "group" | "poll";
  to?: string;
  groupRef?: string;
  text: string;
  idempotencyKey: string;
  providerMessageId: string;
}

export interface FakeMessagingAdapter extends MessagingProvider {
  sent: FakeSentMessage[];
  reset(): void;
}

export function createFakeAdapter(options: { env?: Record<string, string | undefined>; groups?: boolean; polls?: boolean } = {}): FakeMessagingAdapter {
  const env = options.env ?? process.env;
  const groups = options.groups ?? env.FAKE_NATIVE_GROUPS !== "false";
  const polls = options.polls ?? groups;
  const sent: FakeSentMessage[] = [];
  const capabilities: MessagingCapabilities = {
    groups,
    polls,
    effects: false,
    richCards: false,
    maxGroupSize: groups ? 50 : 0,
    perMinuteLimit: 1000,
    perDayLimit: 100000
  };

  function record(entry: Omit<FakeSentMessage, "providerMessageId">) {
    const full = { ...entry, providerMessageId: `fake-msg-${randomUUID()}` };
    sent.push(full);
    return { providerMessageId: full.providerMessageId, chatRef: full.groupRef ?? full.to };
  }

  return {
    name: "fake",
    capabilities,
    normaliseHandle,
    sent,
    reset() {
      sent.length = 0;
    },

    async sendText(to, text, idempotencyKey) {
      return record({ kind: "direct", to: normaliseHandle(to), text, idempotencyKey });
    },

    async createGroup(input: CreateGroupInput) {
      const groupRef = `fake-group:${input.gameId}`;
      const result = record({ kind: "group", groupRef, text: input.openingText, idempotencyKey: input.idempotencyKey });
      return { groupRef, providerMessageId: result.providerMessageId };
    },

    async addToGroup() {
      return;
    },

    async sendToGroup(groupRef, text, idempotencyKey) {
      return record({ kind: "group", groupRef, text, idempotencyKey });
    },

    async createPoll(input: CreatePollInput) {
      const text = [input.question, ...input.options.map((option, index) => `${index + 1}. ${option}`)].filter(Boolean).join("\n");
      const result = record({ kind: "poll", groupRef: input.chatRef, text, idempotencyKey: input.idempotencyKey });
      return {
        providerMessageId: result.providerMessageId ?? "",
        optionIds: input.options.map((_, index) => String(index + 1)),
        mode: polls ? "native" as const : "numbered-text" as const
      };
    },

    verifyWebhook(rawBody, headers) {
      const secret = env.FAKE_WEBHOOK_SECRET;
      const production = (env.NODE_ENV ?? process.env.NODE_ENV) === "production";
      if (!secret && production) throw new MessagingWebhookError("Fake webhook secret is required in production", "webhook_not_configured", 500);
      if (secret && headers.get("x-fake-messaging-secret") !== secret) {
        throw new MessagingWebhookError("Invalid fake webhook secret", "bad_signature", 401);
      }
      let raw: Record<string, unknown>;
      try {
        raw = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        throw new MessagingWebhookError("Invalid JSON webhook body", "invalid_json", 400);
      }
      const senderHandle = normaliseHandle(String(raw.sender ?? raw.from ?? ""));
      const providerEventId = String(raw.event_id ?? raw.message_id ?? "");
      if (!providerEventId || !senderHandle) throw new MessagingWebhookError("Fake webhook is missing event_id/message_id or sender", "invalid_payload", 400);
      const event: InboundEvent = {
        type: "message.received",
        provider: "fake",
        providerEventId,
        providerMessageId: typeof raw.message_id === "string" ? raw.message_id : undefined,
        group: raw.group === true,
        chatRef: typeof raw.chat_ref === "string" ? raw.chat_ref : undefined,
        senderHandle,
        recipientHandle: typeof raw.to === "string" ? normaliseHandle(raw.to) : undefined,
        text: typeof raw.text === "string" ? raw.text : "",
        media: Array.isArray(raw.media) ? raw.media as InboundEvent["media"] : [],
        rawPayload: raw
      };
      return [event];
    }
  };
}
