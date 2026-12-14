import { randomUUID } from "node:crypto";
import { requireEnv } from "../config/env";
import type { OutboundEffect, OutboundExperience, OutboundPart } from "../types";

type FetchLike = typeof fetch;

export interface LinqMessageContent {
  parts?: OutboundPart[];
  effect?: OutboundEffect;
  experience?: OutboundExperience;
  idempotency_key?: string;
}

export interface LinqClient {
  createChat(input: {
    from: string;
    to: string[];
    message: LinqMessageContent;
  }): Promise<{ chatId: string; messageId?: string }>;
  updateChat(chatId: string, input: { display_name?: string }): Promise<void>;
  sendMessage(chatId: string, message: LinqMessageContent): Promise<{ messageId: string }>;
  createPoll(
    chatId: string,
    options: string[],
    idempotencyKey: string
  ): Promise<{ messageId: string; optionIds: string[] }>;
  getPoll(messageId: string): Promise<Array<{ option_id: string; votes: number }>>;
  addParticipant(chatId: string, handle: string): Promise<void>;
  removeParticipant(chatId: string, handle: string): Promise<void>;
  createWebhookSubscription(input: {
    target_url: string;
    subscribed_events: string[];
    phone_numbers?: string[];
  }): Promise<{ id: string; signing_secret: string }>;
}

export class LinqApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: number,
    readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = "LinqApiError";
  }
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return undefined;
}

async function parseError(response: Response): Promise<{ message: string; code?: number }> {
  try {
    const body = (await response.json()) as { message?: string; error?: { message?: string; code?: number }; code?: number };
    return {
      message: body.error?.message ?? body.message ?? `Linq request failed with status ${response.status}`,
      code: body.error?.code ?? body.code
    };
  } catch {
    return { message: `Linq request failed with status ${response.status}` };
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function normaliseBaseUrl(value: string): string {
  const withoutSlash = value.replace(/\/+$/, "");
  return withoutSlash.endsWith("/v3") ? withoutSlash.slice(0, -3) : withoutSlash;
}

// MOCK: in-memory LinqClient for rehearsal runs (LINQ_REHEARSAL=true). Never performs
// network calls; ids are unique within this server process and clearly test-labelled.
const rehearsalRunToken = randomUUID().replaceAll("-", "").slice(0, 12);
let rehearsalChatCounter = 0;
let rehearsalMessageCounter = 0;
let rehearsalPollCounter = 0;

function rehearsalId(kind: "chat" | "message" | "poll", index: number): string {
  return `rehearsal-${rehearsalRunToken}-${kind}-${index}`;
}

function createRehearsalLinqClient(): LinqClient {
  return {
    async createChat() {
      rehearsalChatCounter += 1;
      rehearsalMessageCounter += 1;
      return {
        chatId: rehearsalId("chat", rehearsalChatCounter),
        messageId: rehearsalId("message", rehearsalMessageCounter)
      };
    },

    async updateChat() {
      // Rehearsal no-op: there is no real chat to update.
    },

    async sendMessage() {
      rehearsalMessageCounter += 1;
      return { messageId: rehearsalId("message", rehearsalMessageCounter) };
    },

    async createPoll(_chatId, options) {
      rehearsalPollCounter += 1;
      const messageId = rehearsalId("poll", rehearsalPollCounter);
      return {
        messageId,
        optionIds: options.map((_, index) => `${messageId}-option-${index + 1}`)
      };
    },

    async addParticipant() {
      // Rehearsal no-op: participant management succeeds silently.
    },

    async removeParticipant() {
      // Rehearsal no-op: participant management succeeds silently.
    },

    async getPoll() {
      // Votes only arrive as webhooks, so a real tally would be invented data here;
      // throwing sends callers down their local webhook-tally fallback path instead.
      throw new LinqApiError(
        "Linq rehearsal mode: poll tallies are unavailable; use the local webhook tally fallback",
        501
      );
    },

    async createWebhookSubscription() {
      throw new LinqApiError("Linq rehearsal mode: webhook subscriptions are unsupported", 501);
    }
  };
}

export function createLinqClient(input?: {
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: FetchLike;
}): LinqClient {
  if (process.env.LINQ_REHEARSAL === "true") {
    return createRehearsalLinqClient();
  }

  const env = input?.apiKey
    ? { LINQ_API_KEY: input.apiKey, LINQ_API_BASE: input.baseUrl }
    : requireEnv(["LINQ_API_KEY"]);
  const apiKey = env.LINQ_API_KEY;
  const baseUrl = normaliseBaseUrl(input?.baseUrl ?? env.LINQ_API_BASE ?? "https://api.linqapp.com/api/partner");
  const fetchImpl = input?.fetchImpl ?? fetch;

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {})
      }
    });

    if (!response.ok) {
      const parsed = await parseError(response);
      throw new LinqApiError(parsed.message, response.status, parsed.code, parseRetryAfter(response.headers.get("retry-after")));
    }

    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  return {
    async createChat({ from, to, message }) {
      const result = await request<unknown>("/v3/chats", {
        method: "POST",
        body: JSON.stringify({ from, to, message })
      });
      const chat = asRecord(asRecord(result).chat);
      const sentMessage = asRecord(chat.message);
      return {
        chatId: String(chat.id ?? ""),
        messageId: typeof sentMessage.id === "string" ? sentMessage.id : undefined
      };
    },

    async updateChat(chatId, input) {
      await request<unknown>(`/v3/chats/${encodeURIComponent(chatId)}`, {
        method: "PUT",
        body: JSON.stringify(input)
      });
    },

    async sendMessage(chatId, message) {
      const result = await request<unknown>(`/v3/chats/${encodeURIComponent(chatId)}/messages`, {
        method: "POST",
        body: JSON.stringify({ message })
      });
      const sentMessage = asRecord(asRecord(result).message);
      return { messageId: String(sentMessage.id ?? "") };
    },

    async createPoll(chatId, options, idempotencyKey) {
      const result = await request<unknown>(`/v3/chats/${encodeURIComponent(chatId)}/polls`, {
        method: "POST",
        body: JSON.stringify({
          poll: {
            options: options.map((text) => ({ text })),
            idempotency_key: idempotencyKey
          }
        })
      });
      const envelope = asRecord(result);
      const poll = asRecord(envelope.poll);
      const rawOptions = Array.isArray(poll.options) ? poll.options : [];
      return {
        messageId: String(envelope.message_id ?? ""),
        optionIds: rawOptions.map((option) => String(asRecord(option).option_id ?? ""))
      };
    },

    async addParticipant(chatId, handle) {
      // Participant management is iMessage-group-only and the addition is
      // queued (202); a cross-service participant can still fail downstream,
      // which Linq reports asynchronously.
      await request<unknown>(`/v3/chats/${encodeURIComponent(chatId)}/participants`, {
        method: "POST",
        body: JSON.stringify({ handle })
      });
    },

    async removeParticipant(chatId, handle) {
      await request<unknown>(`/v3/chats/${encodeURIComponent(chatId)}/participants`, {
        method: "DELETE",
        body: JSON.stringify({ handle })
      });
    },

    async getPoll(messageId) {
      const result = await request<unknown>(`/v3/messages/${encodeURIComponent(messageId)}/poll`);
      const envelope = asRecord(result);
      const poll = asRecord(envelope.poll ?? envelope);
      const rawOptions = Array.isArray(poll.options) ? poll.options : [];
      return rawOptions.map((option) => {
        const record = asRecord(option);
        const voters = Array.isArray(record.voters) ? record.voters : [];
        return { option_id: String(record.option_id ?? ""), votes: voters.length };
      });
    },

    async createWebhookSubscription(input) {
      const result = await request<unknown>("/v3/webhook-subscriptions", {
        method: "POST",
        body: JSON.stringify(input)
      });
      const record = asRecord(result);
      return { id: String(record.id ?? ""), signing_secret: String(record.signing_secret ?? "") };
    }
  };
}

let cachedClient: LinqClient | undefined;

export function getLinqClient(): LinqClient {
  cachedClient ??= createLinqClient();
  return cachedClient;
}
