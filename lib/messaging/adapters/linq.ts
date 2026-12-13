import { createLinqClient, type LinqClient } from "../../linq/client";
import { normaliseWebhookPayload } from "../../linq/normalise";
import { verifyLinqWebhookSignature } from "../../linq/signature";
import {
  MessagingWebhookError,
  normaliseHandle,
  type CreateGroupInput,
  type InboundEvent,
  type MessagingCapabilities,
  type MessagingProvider
} from "../types";

export interface LinqAdapterOptions {
  client?: LinqClient;
  env?: Record<string, string | undefined>;
  now?: () => Date;
  fetchImpl?: typeof fetch;
}

const capabilities: MessagingCapabilities = {
  groups: true,
  polls: true,
  effects: true,
  richCards: true,
  maxGroupSize: 31,
  perMinuteLimit: 30,
  perDayLimit: 7000
};


function stickySender(primary: string | undefined, pool: string | undefined, gameId: string): string {
  const values = [...new Set([primary?.trim(), ...(pool ?? "").split(",").map((value) => value.trim())].filter((value): value is string => Boolean(value)))]
  if (values.length === 0) throw new Error("Missing required environment variable: LINQ_FROM_NUMBER");
  let hash = 2166136261;
  for (let index = 0; index < gameId.length; index += 1) {
    hash ^= gameId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return values[(hash >>> 0) % values.length];
}

export function createLinqAdapter(options: LinqAdapterOptions = {}): MessagingProvider {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  let client = options.client;
  const linq = () => {
    client ??= createLinqClient();
    return client;
  };

  return {
    name: "linq",
    capabilities,
    normaliseHandle,

    async sendText(to, text, idempotencyKey) {
      const result = await linq().sendMessage(to, {
        parts: [{ type: "text", value: text }],
        idempotency_key: idempotencyKey
      });
      return { providerMessageId: result.messageId, chatRef: to };
    },

    async createGroup(input: CreateGroupInput) {
      const from = stickySender(env.LINQ_FROM_NUMBER, env.LINQ_FROM_NUMBERS, input.gameId);
      if (input.recipients.length + 1 > capabilities.maxGroupSize) throw new Error(`Linq group exceeds maxGroupSize ${capabilities.maxGroupSize}`);
      const result = await linq().createChat({
        from,
        to: input.recipients.map(normaliseHandle),
        message: {
          parts: [{ type: "text", value: input.openingText }],
          idempotency_key: input.idempotencyKey
        }
      });
      if (!result.chatId) throw new Error("Linq did not return a group chat id");
      try {
        await linq().updateChat(result.chatId, { display_name: input.title });
      } catch {
        console.warn("[messaging] group title update failed", { provider: "linq" });
      }
      return { groupRef: result.chatId, providerMessageId: result.messageId };
    },


    async addToGroup(groupRef, handle, idempotencyKey) {
      const apiKey = env.LINQ_API_KEY?.trim();
      if (!apiKey) throw new Error("Missing required environment variable: LINQ_API_KEY");
      const baseUrl = (env.LINQ_API_BASE ?? "https://api.linqapp.com/api/partner").replace(/\/+$/, "").replace(/\/v3$/, "");
      const response = await fetchImpl(`${baseUrl}/v3/chats/${encodeURIComponent(groupRef)}/participants`, {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "X-Idempotency-Key": idempotencyKey
        },
        body: JSON.stringify({ handle: normaliseHandle(handle) })
      });
      if (!response.ok) throw new Error(`Linq add participant failed with status ${response.status}`);
    },

    async sendToGroup(groupRef, text, idempotencyKey) {
      const result = await linq().sendMessage(groupRef, {
        parts: [{ type: "text", value: text }],
        idempotency_key: idempotencyKey
      });
      return { providerMessageId: result.messageId, chatRef: groupRef };
    },

    async createPoll(input) {
      if (input.question) {
        await linq().sendMessage(input.chatRef, {
          parts: [{ type: "text", value: input.question }],
          idempotency_key: `${input.idempotencyKey}:question`
        });
      }
      const result = await linq().createPoll(input.chatRef, input.options, `${input.idempotencyKey}:poll`);
      return { providerMessageId: result.messageId, optionIds: result.optionIds, mode: "native" };
    },

    verifyWebhook(rawBody, headers) {
      const secret = env.LINQ_WEBHOOK_SECRET;
      if (!secret) throw new MessagingWebhookError("Linq webhook secret is not configured", "webhook_not_configured", 500);
      const verification = verifyLinqWebhookSignature(rawBody, headers, secret, options.now?.() ?? new Date());
      if (!verification.ok) throw new MessagingWebhookError("Invalid Linq webhook signature", verification.reason, 401);

      let payload: unknown;
      try {
        payload = JSON.parse(rawBody) as unknown;
      } catch {
        throw new MessagingWebhookError("Invalid JSON webhook body", "invalid_json", 400);
      }
      const normalised = normaliseWebhookPayload(payload);
      if (normalised.kind !== "message") return [];
      return [{
        type: "message.received",
        provider: "linq",
        providerEventId: verification.eventId,
        providerMessageId: normalised.messageId || undefined,
        group: normalised.isGroup,
        chatRef: normalised.chatId,
        senderHandle: normaliseHandle(normalised.senderHandle),
        text: normalised.text,
        media: normalised.media,
        rawPayload: payload
      } satisfies InboundEvent];
    }
  };
}
