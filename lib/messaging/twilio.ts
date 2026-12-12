import { createHmac, timingSafeEqual } from "node:crypto";
import {
  fanoutPrefix,
  numberedPollText,
  parseNumberPool,
  stickySenderNumber,
  textFromMessagingParts,
  MessagingProviderError,
  type MessagingProvider,
  type MessagingRecipient,
  type MessagingSendInput,
  type MessagingWebhookInput
} from "./provider";

type FetchLike = typeof fetch;

export interface TwilioMessagingProviderOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
}

function mediaUrls(input: MessagingSendInput): string[] {
  return input.parts
    .filter((part) => part.type === "media" && typeof part.url === "string")
    .map((part) => String(part.url))
    .slice(0, 10);
}

function twilioSignature(authToken: string, url: string, params: URLSearchParams): string {
  const sorted = [...params.entries()].sort(([left], [right]) => left.localeCompare(right));
  const payload = url + sorted.map(([key, value]) => `${key}${value}`).join("");
  return createHmac("sha1", authToken).update(payload).digest("base64");
}

export function verifyTwilioWebhookSignature(
  input: MessagingWebhookInput,
  authToken: string
): { ok: true; eventId: string } | { ok: false; reason: string } {
  if (!input.url) return { ok: false, reason: "missing_url" };
  const signature = input.headers.get("x-twilio-signature");
  if (!signature) return { ok: false, reason: "missing_headers" };
  const params = new URLSearchParams(input.rawBody);
  const expected = twilioSignature(authToken, input.url, params);
  const expectedBytes = Buffer.from(expected, "utf8");
  const candidateBytes = Buffer.from(signature, "utf8");
  if (candidateBytes.length !== expectedBytes.length || !timingSafeEqual(candidateBytes, expectedBytes)) {
    return { ok: false, reason: "bad_signature" };
  }
  return { ok: true, eventId: params.get("MessageSid") ?? params.get("SmsSid") ?? `twilio:${Date.now()}` };
}

export function createTwilioMessagingProvider(options: TwilioMessagingProviderOptions = {}): MessagingProvider {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const numbers = parseNumberPool(env.TWILIO_FROM_NUMBERS, env.TWILIO_FROM_NUMBER);
  const groupNumbers = parseNumberPool(env.TWILIO_GROUP_FROM_NUMBERS);

  function config() {
    const accountSid = env.TWILIO_ACCOUNT_SID;
    const authToken = env.TWILIO_AUTH_TOKEN;
    if (!accountSid || !authToken) {
      throw new Error("Missing required environment variables: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN");
    }
    return { accountSid, authToken };
  }

  function senderFor(gameId: string | undefined): string {
    const sender = stickySenderNumber(numbers, gameId ?? "default");
    if (!sender) throw new Error("Missing required environment variables: TWILIO_FROM_NUMBER or TWILIO_FROM_NUMBERS");
    return sender;
  }

  async function sendSms(input: {
    gameId?: string;
    to: string;
    body: string;
    media?: string[];
    idempotencyKey: string;
    from?: string;
  }): Promise<{ messageId: string; chatId: string }> {
    const { accountSid, authToken } = config();
    const body = new URLSearchParams({
      To: input.to,
      From: input.from ?? senderFor(input.gameId),
      Body: input.body
    });
    for (const mediaUrl of input.media ?? []) body.append("MediaUrl", mediaUrl);

    const response = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Twilio-Idempotency-Key": input.idempotencyKey
      },
      body
    });
    const payload = (await response.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (!response.ok) {
      const retryAfter = response.headers.get("retry-after");
      const retryAfterMs = retryAfter && Number.isFinite(Number(retryAfter)) ? Number(retryAfter) * 1000 : undefined;
      throw new MessagingProviderError(payload.message ?? `Twilio request failed with status ${response.status}`, response.status, retryAfterMs);
    }
    return { messageId: String(payload.sid ?? ""), chatId: input.to };
  }

  function flatten(input: MessagingSendInput): string {
    const text = textFromMessagingParts(input.parts).trim();
    if (text) return text;
    const checkoutUrl = input.experience?.params.checkout_url;
    if (input.experience?.action === "request_payment" && typeof checkoutUrl === "string") {
      return `Pay here: ${checkoutUrl}`;
    }
    if (input.experience) throw new Error(`Twilio does not support ${input.experience.name} experience cards`);
    return text;
  }

  function isPermanentRecipientError(error: unknown): boolean {
    const status = typeof error === "object" && error !== null && "status" in error ? (error as { status?: unknown }).status : undefined;
    return typeof status === "number" && status >= 400 && status < 500 && status !== 429;
  }

  async function fanout(input: {
    gameId: string;
    code?: string;
    recipients: MessagingRecipient[];
    body: string;
    media?: string[];
    idempotencyKey: string;
    senderHandle?: string;
    senderDisplayName?: string;
    from?: string;
  }) {
    const recipients = input.recipients.filter((recipient) => recipient.handle !== input.senderHandle);
    let firstMessageId = "";
    let firstPermanentError: unknown;
    for (const [index, recipient] of recipients.entries()) {
      const prefix = fanoutPrefix(input.code, input.senderDisplayName);
      try {
        const result = await sendSms({
          gameId: input.gameId,
          to: recipient.handle,
          body: input.body.startsWith("[Santa") ? input.body : `${prefix}${input.body}`,
          media: input.media,
          idempotencyKey: `${input.idempotencyKey}:fanout:${index}`,
          from: input.from
        });
        firstMessageId ||= result.messageId;
      } catch (error) {
        if (!isPermanentRecipientError(error)) throw error;
        firstPermanentError ??= error;
      }
    }
    if (!firstMessageId && firstPermanentError) throw firstPermanentError;
    return { messageId: firstMessageId || `${input.idempotencyKey}:no-recipients` };
  }

  return {
    name: "twilio",
    capabilities: { nativeGroups: false, nativePolls: false, fanoutGroups: true },
    senderNumbers: () => numbers,

    async sendDirect(input) {
      const to = input.to ?? input.chatId;
      if (!to) throw new Error("Twilio direct sends require a recipient handle");
      return sendSms({
        gameId: input.gameId,
        to,
        body: flatten(input),
        media: mediaUrls(input),
        idempotencyKey: input.idempotencyKey
      });
    },

    async createGroup(input) {
      const groupSender = stickySenderNumber(groupNumbers, input.gameId);
      const result = await fanout({
        gameId: input.gameId,
        code: input.code,
        recipients: input.recipients,
        body: input.openingText,
        idempotencyKey: input.idempotencyKey,
        from: groupSender
      });
      return {
        groupId: groupSender ? `twilio-fanout:${groupSender}` : `twilio-fanout:${input.gameId}`,
        messageId: result.messageId,
        fanout: true
      };
    },

    async sendGroup(input) {
      if (!input.recipients || input.recipients.length === 0) {
        throw new Error("Twilio fan-out group sends require recipients");
      }
      const groupSender = input.groupId.startsWith("twilio-fanout:+") ? input.groupId.slice("twilio-fanout:".length) : undefined;
      return fanout({
        gameId: input.gameId ?? input.groupId,
        code: input.code,
        recipients: input.recipients,
        senderHandle: input.senderHandle,
        senderDisplayName: input.senderDisplayName,
        body: flatten(input),
        media: mediaUrls(input),
        idempotencyKey: input.idempotencyKey,
        from: groupSender
      });
    },

    async sendPoll(input) {
      if (!input.recipients || input.recipients.length === 0) {
        throw new Error("Twilio poll fallback requires recipients");
      }
      const groupSender = input.chatId.startsWith("twilio-fanout:+") ? input.chatId.slice("twilio-fanout:".length) : undefined;
      const result = await fanout({
        gameId: input.gameId ?? input.chatId,
        recipients: input.recipients,
        code: input.code,
        body: numberedPollText(input.question, input.options, input.includeQuestion !== false),
        idempotencyKey: input.idempotencyKey,
        from: groupSender
      });
      return {
        messageId: result.messageId,
        optionIds: input.options.map((_, index) => String(index + 1)),
        mode: "numbered-text" as const
      };
    },

    verifyWebhook(input) {
      const authToken = env.TWILIO_AUTH_TOKEN;
      if (!authToken) return { ok: false as const, reason: "webhook_not_configured" };
      return verifyTwilioWebhookSignature(input, authToken);
    },

    parseInbound(input) {
      const params = new URLSearchParams(input.rawBody);
      const messageId = params.get("MessageSid") ?? params.get("SmsSid") ?? "";
      const mediaCount = Number(params.get("NumMedia") ?? "0");
      const media = Array.from({ length: Number.isFinite(mediaCount) ? mediaCount : 0 }, (_, index) => {
        const url = params.get(`MediaUrl${index}`);
        const mime = params.get(`MediaContentType${index}`) ?? "application/octet-stream";
        if (!url) return null;
        const kind = mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : "file";
        return { url, mime, kind };
      }).filter((item): item is NonNullable<typeof item> => Boolean(item));

      return {
        kind: "message" as const,
        provider: "twilio" as const,
        eventType: "message.received",
        eventId: messageId || undefined,
        messageId,
        chatId: groupNumbers.includes(params.get("To") ?? "") ? `twilio-fanout:${params.get("To")}` : params.get("From") ?? "",
        isGroup: groupNumbers.includes(params.get("To") ?? ""),
        senderHandle: params.get("From") ?? "",
        recipientHandle: params.get("To") ?? undefined,
        text: params.get("Body") ?? "",
        media
      };
    }
  };
}
