import { createLinqClient, type LinqClient } from "../linq/client";
import { normaliseWebhookPayload } from "../linq/normalise";
import { verifyLinqWebhookSignature } from "../linq/signature";
import {
  parseNumberPool,
  type MessagingProvider,
  type MessagingWebhookInput,
  type NormalizedInboundEvent
} from "./provider";

export interface LinqMessagingProviderOptions {
  client?: LinqClient;
  env?: Record<string, string | undefined>;
}

function withProvider(event: ReturnType<typeof normaliseWebhookPayload>): NormalizedInboundEvent {
  return { ...event, provider: "linq" } as NormalizedInboundEvent;
}

export function createLinqMessagingProvider(options: LinqMessagingProviderOptions = {}): MessagingProvider {
  const env = options.env ?? process.env;
  const poolNumbers = parseNumberPool(env.LINQ_FROM_NUMBERS);
  const numbers = parseNumberPool(env.LINQ_FROM_NUMBERS, env.LINQ_FROM_NUMBER);
  let client: LinqClient | undefined = options.client;
  const linq = () => {
    client ??= createLinqClient();
    return client;
  };

  return {
    name: "linq",
    capabilities: { nativeGroups: true, nativePolls: true, fanoutGroups: false },
    senderNumbers: () => numbers,

    async sendDirect(input) {
      if (!input.chatId) throw new Error("Linq direct sends require a chat id");
      return linq().sendMessage(input.chatId, {
        parts: input.parts,
        effect: input.effect,
        experience: input.experience,
        idempotency_key: input.idempotencyKey
      });
    },

    async createGroup(input) {
      if (poolNumbers.length > 1 && !env.LINQ_FROM_NUMBER) {
        throw new Error("Linq sender pools are unsafe with inbound-first lines; set LINQ_FROM_NUMBER to the line players texted");
      }
      const from = env.LINQ_FROM_NUMBER ?? poolNumbers[0];
      if (!from) throw new Error("Missing required environment variables: LINQ_FROM_NUMBER");
      const result = await linq().createChat({
        from,
        to: input.recipients.map((recipient) => recipient.handle),
        message: {
          parts: [{ type: "text", value: input.openingText }],
          idempotency_key: input.idempotencyKey
        }
      });
      if (!result.chatId) throw new Error("Linq did not return a group chat id");
      try {
        await linq().updateChat(result.chatId, { display_name: `Santa Protocol ${input.code}` });
      } catch {
        console.warn("[messaging] Linq group title update failed", { chatIdPresent: true });
      }
      return { groupId: result.chatId, messageId: result.messageId, fanout: false };
    },

    async sendGroup(input) {
      return linq().sendMessage(input.groupId, {
        parts: input.parts,
        effect: input.effect,
        experience: input.experience,
        idempotency_key: input.idempotencyKey
      });
    },

    async sendPoll(input) {
      const key = input.idempotencyKey;
      if (input.includeQuestion !== false) {
        await linq().sendMessage(input.chatId, {
          parts: [{ type: "text", value: input.question }],
          idempotency_key: `${key}:question`
        });
      }
      const result = await linq().createPoll(input.chatId, input.options, `${key}:poll`);
      return { ...result, mode: "native" as const };
    },

    async getPoll(pollMessageId: string) {
      return linq().getPoll(pollMessageId);
    },

    verifyWebhook(input: MessagingWebhookInput) {
      const secret = env.LINQ_WEBHOOK_SECRET;
      if (!secret) return { ok: false as const, reason: "webhook_not_configured" };
      return verifyLinqWebhookSignature(input.rawBody, input.headers, secret);
    },

    parseInbound(input: MessagingWebhookInput) {
      try {
        return withProvider(normaliseWebhookPayload(JSON.parse(input.rawBody)));
      } catch {
        return { kind: "ignored" as const, provider: "linq" as const, eventType: "invalid_json" };
      }
    }
  };
}
