import { randomUUID } from "node:crypto";
import type { EventMedia } from "../types";
import {
  fanoutPrefix,
  numberedPollText,
  parseNumberPool,
  stickySenderNumber,
  textFromMessagingParts,
  type MessagingProvider,
  type MessagingRecipient,
  type NormalizedInboundEvent
} from "./provider";

type FetchLike = typeof fetch;

export interface FakeSentMessage {
  kind: "direct" | "group" | "poll";
  gameId?: string;
  chatId: string;
  from?: string;
  to?: string;
  recipients?: MessagingRecipient[];
  text: string;
  idempotencyKey: string;
  messageId: string;
  fanout: boolean;
}

export interface FakeMessagingProvider extends MessagingProvider {
  sent: FakeSentMessage[];
  reset(): void;
}

export interface FakeMessagingProviderOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
}

async function postToHttpInbox(url: string | undefined, record: FakeSentMessage, fetchImpl: FetchLike): Promise<void> {
  if (!url) return;
  try {
    await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(record),
      signal: AbortSignal.timeout(2_000)
    });
  } catch {
    // The fake inbox is a development convenience; delivery must remain inspectable in memory.
  }
}

export function createFakeMessagingProvider(options: FakeMessagingProviderOptions = {}): FakeMessagingProvider {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const configuredNumbers = parseNumberPool(env.FAKE_FROM_NUMBERS, env.FAKE_FROM_NUMBER);
  const numbers = configuredNumbers.length > 0 ? configuredNumbers : ["+15550001000"];
  const inboxUrl = env.FAKE_MESSAGING_INBOX_URL;
  const nativeGroups = env.FAKE_NATIVE_GROUPS !== "false";
  const sent: FakeSentMessage[] = [];

  function sender(gameId?: string) {
    return stickySenderNumber(numbers, gameId ?? "default");
  }

  async function record(entry: Omit<FakeSentMessage, "messageId"> & { messageId?: string }) {
    const full = { ...entry, messageId: entry.messageId || `fake-msg-${randomUUID()}` };
    sent.push(full);
    await postToHttpInbox(inboxUrl, full, fetchImpl);
    return { messageId: full.messageId, chatId: full.chatId };
  }

  function flatten(parts: Parameters<typeof textFromMessagingParts>[0]) {
    return textFromMessagingParts(parts);
  }

  async function fanout(input: {
    kind: "group" | "poll";
    gameId?: string;
    chatId: string;
    code?: string;
    recipients: MessagingRecipient[];
    text: string;
    idempotencyKey: string;
    senderHandle?: string;
  }) {
    const recipients = input.recipients.filter((recipient) => recipient.handle !== input.senderHandle);
    let firstMessageId = "";
    for (const [index, recipient] of recipients.entries()) {
      const result = await record({
        kind: input.kind,
        gameId: input.gameId,
        chatId: input.chatId,
        from: sender(input.gameId),
        to: recipient.handle,
        recipients: [recipient],
        text: input.text.startsWith("[Santa") ? input.text : `${fanoutPrefix(input.code)}${input.text}`,
        idempotencyKey: `${input.idempotencyKey}:fanout:${index}`,
        fanout: true
      });
      firstMessageId ||= result.messageId;
    }
    return { messageId: firstMessageId || `${input.idempotencyKey}:no-recipients`, chatId: input.chatId };
  }

  return {
    name: "fake",
    capabilities: { nativeGroups, nativePolls: nativeGroups, fanoutGroups: true },
    senderNumbers: () => numbers,
    sent,
    reset() {
      sent.length = 0;
    },

    async sendDirect(input) {
      return record({
        kind: "direct",
        gameId: input.gameId,
        chatId: input.chatId ?? input.to ?? "",
        from: sender(input.gameId),
        to: input.to,
        text: flatten(input.parts),
        idempotencyKey: input.idempotencyKey,
        fanout: false
      });
    },

    async createGroup(input) {
      const groupId = nativeGroups ? `fake-group:${input.gameId}` : `fake-fanout:${input.gameId}`;
      if (!nativeGroups) {
        const result = await fanout({
          kind: "group",
          gameId: input.gameId,
          chatId: groupId,
          code: input.code,
          recipients: input.recipients,
          text: input.openingText,
          idempotencyKey: input.idempotencyKey
        });
        return { groupId, messageId: result.messageId, fanout: true };
      }
      const result = await record({
        kind: "group",
        gameId: input.gameId,
        chatId: groupId,
        from: sender(input.gameId),
        recipients: input.recipients,
        text: input.openingText,
        idempotencyKey: input.idempotencyKey,
        fanout: false
      });
      return { groupId, messageId: result.messageId, fanout: false };
    },

    async sendGroup(input) {
      if (!nativeGroups) {
        return fanout({
          kind: "group",
          gameId: input.gameId,
          chatId: input.groupId,
          code: input.code,
          recipients: input.recipients ?? [],
          text: flatten(input.parts),
          idempotencyKey: input.idempotencyKey,
          senderHandle: input.senderHandle
        });
      }
      return record({
        kind: "group",
        gameId: input.gameId,
        chatId: input.groupId,
        from: sender(input.gameId),
        text: flatten(input.parts),
        idempotencyKey: input.idempotencyKey,
        fanout: false
      });
    },

    async sendPoll(input) {
      if (!nativeGroups) {
        const result = await fanout({
          kind: "poll",
          gameId: input.gameId,
          chatId: input.chatId,
          code: input.code,
          recipients: input.recipients ?? [],
          text: numberedPollText(input.question, input.options, input.includeQuestion !== false),
          idempotencyKey: input.idempotencyKey
        });
        return {
          messageId: result.messageId,
          optionIds: input.options.map((_, index) => String(index + 1)),
          mode: "numbered-text" as const
        };
      }
      const text = [input.question, ...input.options.map((option) => `• ${option}`)].join("\n");
      const result = await record({
        kind: "poll",
        gameId: input.gameId,
        chatId: input.chatId,
        from: sender(input.gameId),
        recipients: input.recipients,
        text,
        idempotencyKey: input.idempotencyKey,
        fanout: false
      });
      return {
        messageId: result.messageId,
        optionIds: input.options.map((_, index) => `fake-option-${index + 1}`),
        mode: "native" as const
      };
    },

    verifyWebhook(input) {
      const secret = env.FAKE_WEBHOOK_SECRET;
      if (!secret && (env.NODE_ENV ?? process.env.NODE_ENV) === "production") {
        return { ok: false as const, reason: "webhook_not_configured" };
      }
      if (secret && input.headers.get("x-fake-messaging-secret") !== secret) {
        return { ok: false as const, reason: "bad_signature" };
      }
      let eventId = `fake:${Date.now()}`;
      try {
        const parsed = JSON.parse(input.rawBody) as { event_id?: unknown; message_id?: unknown };
        eventId = String(parsed.event_id ?? parsed.message_id ?? eventId);
      } catch {
      }
      return { ok: true as const, eventId };
    },

    parseInbound(input): NormalizedInboundEvent {
      try {
        const raw = JSON.parse(input.rawBody) as Record<string, unknown>;
        const kind = typeof raw.kind === "string" ? raw.kind : "message";
        if (kind === "poll.vote") {
          return {
            kind: "poll.vote",
            provider: "fake",
            eventType: raw.op === "remove" ? "poll.vote.removed" : "poll.vote.added",
            pollMessageId: String(raw.poll_message_id ?? ""),
            optionId: String(raw.option_id ?? ""),
            senderHandle: String(raw.from ?? ""),
            op: raw.op === "remove" ? "remove" : "add"
          };
        }
        if (kind !== "message") return { kind: "ignored", provider: "fake", eventType: String(raw.event_type ?? kind) };
        return {
          kind: "message",
          provider: "fake",
          eventType: "message.received",
          eventId: typeof raw.event_id === "string" ? raw.event_id : undefined,
          messageId: String(raw.message_id ?? `fake-inbound-${randomUUID()}`),
          chatId: String(raw.chat_id ?? raw.from ?? ""),
          isGroup: raw.is_group === true,
          senderHandle: String(raw.from ?? ""),
          recipientHandle: typeof raw.to === "string" ? raw.to : undefined,
          text: String(raw.text ?? ""),
          media: Array.isArray(raw.media) ? (raw.media as EventMedia[]) : []
        };
      } catch {
        return { kind: "ignored", provider: "fake", eventType: "invalid_json" };
      }
    }
  };
}
