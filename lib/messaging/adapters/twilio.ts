import {
  MessagingProviderError,
  MessagingWebhookError,
  normaliseHandle,
  type InboundEvent,
  type MessagingCapabilities,
  type MessagingProvider
} from "../types";
import { safeEqual, twilioSignature } from "./twilio-signature";

type FetchLike = typeof fetch;

export interface TwilioAdapterOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
}

const capabilities: MessagingCapabilities = {
  groups: false,
  polls: false,
  effects: false,
  richCards: false,
  maxGroupSize: 0,
  perMinuteLimit: 60,
  perDayLimit: Number.MAX_SAFE_INTEGER
};


function stickySender(primary: string, pool: string | undefined, gameId: string | undefined): string {
  const values = [...new Set([primary, ...(pool ?? "").split(",").map((value) => value.trim()).filter(Boolean)])];
  if (!gameId || values.length <= 1) return values[0];
  let hash = 2166136261;
  for (let index = 0; index < gameId.length; index += 1) {
    hash ^= gameId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return values[(hash >>> 0) % values.length];
}

function mediaKind(mime: string): string {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "file";
}

export function createTwilioAdapter(options: TwilioAdapterOptions = {}): MessagingProvider {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;

  function config() {
    const accountSid = env.TWILIO_ACCOUNT_SID?.trim();
    const authToken = env.TWILIO_AUTH_TOKEN?.trim();
    const from = (env.TWILIO_FROM_NUMBER ?? env.TWILIO_FROM_NUMBERS?.split(",")[0])?.trim();
    if (!accountSid || !authToken || !from) {
      throw new Error("Missing required environment variables: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER");
    }
    return { accountSid, authToken, from };
  }

  return {
    name: "twilio",
    capabilities,
    normaliseHandle,

    async sendText(to, text, idempotencyKey, sendOptions) {
      const { accountSid, authToken, from } = config();
      const sender = stickySender(from, env.TWILIO_FROM_NUMBERS, sendOptions?.gameId);
      const body = new URLSearchParams({ To: normaliseHandle(to), From: sender, Body: text });
      const response = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`, {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
          "Idempotency-Key": idempotencyKey
        },
        body
      });
      const payload = (await response.json().catch(() => ({}))) as { sid?: string; message?: string };
      if (!response.ok) {
        const retryAfter = response.headers.get("retry-after");
        const retryAfterMs = retryAfter && Number.isFinite(Number(retryAfter)) ? Number(retryAfter) * 1000 : undefined;
        throw new MessagingProviderError(payload.message ?? `Twilio request failed with status ${response.status}`, response.status, retryAfterMs);
      }
      return { providerMessageId: String(payload.sid ?? ""), chatRef: normaliseHandle(to) };
    },

    verifyWebhook(rawBody, headers, url) {
      const authToken = (env.TWILIO_WEBHOOK_AUTH_TOKEN ?? env.TWILIO_AUTH_TOKEN)?.trim();
      if (!authToken) throw new MessagingWebhookError("Twilio auth token is not configured", "webhook_not_configured", 500);
      const webhookUrl = env.TWILIO_WEBHOOK_URL ?? url;
      if (!webhookUrl) throw new MessagingWebhookError("Twilio webhook URL is unavailable for signature validation", "missing_url", 500);
      const signature = headers.get("x-twilio-signature");
      const params = new URLSearchParams(rawBody);
      if (!signature || !safeEqual(signature, twilioSignature(authToken, webhookUrl, params))) {
        throw new MessagingWebhookError("Invalid Twilio webhook signature", "bad_signature", 401);
      }

      const messageId = params.get("MessageSid") ?? params.get("SmsSid") ?? "";
      const sender = normaliseHandle(params.get("From") ?? "");
      if (!messageId || !sender) throw new MessagingWebhookError("Twilio webhook is missing MessageSid or From", "invalid_payload", 400);
      const mediaCount = Number(params.get("NumMedia") ?? "0");
      const media = Array.from({ length: Number.isFinite(mediaCount) ? mediaCount : 0 }, (_, index) => {
        const mediaUrl = params.get(`MediaUrl${index}`);
        const mime = params.get(`MediaContentType${index}`) ?? "application/octet-stream";
        return mediaUrl ? { url: mediaUrl, mime, kind: mediaKind(mime) } : null;
      }).filter((item): item is NonNullable<typeof item> => Boolean(item));
      return [{
        type: "message.received",
        provider: "twilio",
        providerEventId: messageId,
        providerMessageId: messageId || undefined,
        group: false,
        senderHandle: sender,
        recipientHandle: normaliseHandle(params.get("To") ?? ""),
        text: params.get("Body") ?? "",
        media,
        rawPayload: Object.fromEntries(params.entries())
      } satisfies InboundEvent];
    }
  };
}
