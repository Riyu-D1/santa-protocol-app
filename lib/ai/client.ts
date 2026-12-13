import { redactText } from "../security/redaction";

export interface AiClientEnv {
  AI_BASE_URL?: string;
  AI_API_KEY?: string;
  AI_MODEL?: string;
  AI_VISION_MODEL?: string;
  AI_TRANSCRIBE_MODEL?: string;
  AI_COST_CAP_PER_GAME_CENTS?: string;
  AI_INPUT_COST_PER_1K_CENTS?: string;
  AI_OUTPUT_COST_PER_1K_CENTS?: string;
  AI_TRANSCRIBE_COST_PER_MINUTE_CENTS?: string;
}

export interface AiLogEntry {
  operation: "chat" | "vision" | "transcription";
  model: string;
  latencyMs: number;
  promptChars: number;
  redactedSummary: string;
  costCents?: number;
}

export type AiLogger = (entry: AiLogEntry) => void;

export class AiRequestError extends Error {
  constructor(message: string, readonly retryable = false) {
    super(message);
    this.name = "AiRequestError";
  }
}

export class AiCostCapError extends AiRequestError {
  constructor(message: string) {
    super(message, false);
    this.name = "AiCostCapError";
  }
}

export interface AiClientOptions {
  env?: AiClientEnv;
  fetchImpl?: typeof fetch;
  logger?: AiLogger;
  timeoutMs?: number;
  retries?: number;
}

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }>;
}

export interface AiChatInput {
  model?: string;
  messages: ChatMessage[];
  maxTokens: number;
  json?: boolean;
  timeoutMs?: number;
  costCapCents?: number;
}

export interface AiTranscribeInput {
  bytes: Uint8Array;
  mime: string;
  filename?: string;
  durationSeconds?: number;
  timeoutMs?: number;
  costCapCents?: number;
}

export interface AiClient {
  config: {
    baseUrl: string;
    model: string;
    visionModel?: string;
    transcribeModel?: string;
  };
  chat(input: AiChatInput): Promise<string>;
  transcribe(input: AiTranscribeInput): Promise<string>;
}

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_RETRIES = 1;
const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
// Conservative internal planning rates, not claims about any vendor's price.
const DEFAULT_INPUT_COST_PER_1K_CENTS = 1;
const DEFAULT_OUTPUT_COST_PER_1K_CENTS = 4;
const DEFAULT_TRANSCRIBE_COST_PER_MINUTE_CENTS = 2;

function numberEnv(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function messageText(messages: ChatMessage[]): string {
  return messages.map((message) => typeof message.content === "string"
    ? message.content
    : message.content.map((part) => part.type === "text" ? part.text : "[image]").join(" ")
  ).join("\n");
}

function extensionForMime(mime: string): string {
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4") || mime.includes("m4a")) return "m4a";
  if (mime.includes("png")) return "png";
  if (mime.includes("webp")) return "webp";
  return "jpg";
}

async function fetchWithTimeout(fetchImpl: typeof fetch, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function responseError(response: Response, body: string): AiRequestError {
  const retryable = response.status === 429 || response.status >= 500;
  return new AiRequestError(`AI provider returned ${response.status}: ${redactText(body).slice(0, 160)}`, retryable);
}

export function createAiClient(options: AiClientOptions = {}): AiClient | null {
  const env = options.env ?? process.env;
  const baseUrl = env.AI_BASE_URL?.replace(/\/$/, "");
  const apiKey = env.AI_API_KEY;
  const model = env.AI_MODEL;
  if (!baseUrl || !apiKey || !model) return null;
  const fetchImpl = options.fetchImpl ?? fetch;
  const logger = options.logger ?? (() => undefined);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retries = options.retries ?? DEFAULT_RETRIES;
  const defaultCostCap = numberEnv(env.AI_COST_CAP_PER_GAME_CENTS, 25);
  const inputCostPer1K = numberEnv(env.AI_INPUT_COST_PER_1K_CENTS, DEFAULT_INPUT_COST_PER_1K_CENTS);
  const outputCostPer1K = numberEnv(env.AI_OUTPUT_COST_PER_1K_CENTS, DEFAULT_OUTPUT_COST_PER_1K_CENTS);
  const transcribeCostPerMinute = numberEnv(env.AI_TRANSCRIBE_COST_PER_MINUTE_CENTS, DEFAULT_TRANSCRIBE_COST_PER_MINUTE_CENTS);

  async function withRetry<T>(operation: () => Promise<T>): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;
        const retryable = error instanceof AiRequestError ? error.retryable : error instanceof Error && error.name === "AbortError";
        if (!retryable || attempt >= retries) break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    throw lastError instanceof Error ? lastError : new AiRequestError("AI request failed");
  }

  return {
    config: {
      baseUrl,
      model,
      visionModel: env.AI_VISION_MODEL,
      transcribeModel: env.AI_TRANSCRIBE_MODEL
    },

    async chat(input) {
      const started = Date.now();
      const selectedModel = input.model ?? model;
      const cap = input.costCapCents ?? defaultCostCap;
      const prompt = messageText(input.messages);
      const estimatedInputTokens = estimateTokens(prompt);
      const worstCaseCost = ((estimatedInputTokens / 1000) * inputCostPer1K) + ((input.maxTokens / 1000) * outputCostPer1K);
      if (worstCaseCost > cap) {
        throw new AiCostCapError(`AI chat worst-case cost ${worstCaseCost.toFixed(3)}c exceeds cap ${cap}c`);
      }

      const body = JSON.stringify({
        model: selectedModel,
        messages: input.messages,
        max_tokens: input.maxTokens,
        temperature: 0,
        ...(input.json ? { response_format: { type: "json_object" } } : {})
      });
      const text = await withRetry(async () => {
        const response = await fetchWithTimeout(fetchImpl, `${baseUrl}/chat/completions`, {
          method: "POST",
          headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
          body
        }, input.timeoutMs ?? timeoutMs);
        if (!response.ok) throw responseError(response, await response.text().catch(() => ""));
        const payload = await response.json() as {
          choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> | null } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        const content = payload.choices?.[0]?.message?.content;
        const output = typeof content === "string"
          ? content
          : Array.isArray(content)
            ? content.map((part) => part.text ?? "").join("")
            : "";
        if (!output.trim()) throw new AiRequestError("AI provider returned an empty completion");
        const costCents = (((payload.usage?.prompt_tokens ?? estimatedInputTokens) / 1000) * inputCostPer1K)
          + (((payload.usage?.completion_tokens ?? estimateTokens(output)) / 1000) * outputCostPer1K);
        if (costCents > cap) throw new AiCostCapError(`AI chat cost ${costCents.toFixed(3)}c exceeds cap ${cap}c`);
        logger({
          operation: input.messages.some((message) => Array.isArray(message.content)) ? "vision" : "chat",
          model: selectedModel,
          latencyMs: Date.now() - started,
          promptChars: prompt.length,
          redactedSummary: redactText(prompt).slice(0, 120),
          costCents
        });
        return output.trim();
      });
      return text;
    },

    async transcribe(input) {
      const started = Date.now();
      const selectedModel = env.AI_TRANSCRIBE_MODEL;
      if (!selectedModel) throw new AiRequestError("AI_TRANSCRIBE_MODEL is not configured");
      if (input.bytes.byteLength > MAX_MEDIA_BYTES) throw new AiRequestError("audio is too large");
      const cap = input.costCapCents ?? defaultCostCap;
      const minutes = Math.max(1 / 60, (input.durationSeconds ?? 60) / 60);
      const estimatedCost = minutes * transcribeCostPerMinute;
      if (estimatedCost > cap) throw new AiCostCapError(`AI transcription estimated cost ${estimatedCost.toFixed(3)}c exceeds cap ${cap}c`);

      return withRetry(async () => {
        const form = new FormData();
        const mime = input.mime || "audio/mpeg";
        const filename = input.filename ?? `wish.${extensionForMime(mime)}`;
        form.set("model", selectedModel);
        form.set("response_format", "json");
        form.set("file", new Blob([new Uint8Array(input.bytes).buffer as ArrayBuffer], { type: mime }), filename);
        const response = await fetchWithTimeout(fetchImpl, `${baseUrl}/audio/transcriptions`, {
          method: "POST",
          headers: { authorization: `Bearer ${apiKey}` },
          body: form
        }, input.timeoutMs ?? timeoutMs);
        if (!response.ok) throw responseError(response, await response.text().catch(() => ""));
        const payload = await response.json() as { text?: unknown };
        if (typeof payload.text !== "string" || !payload.text.trim()) throw new AiRequestError("AI provider returned empty transcription");
        logger({
          operation: "transcription",
          model: selectedModel,
          latencyMs: Date.now() - started,
          promptChars: input.bytes.byteLength,
          redactedSummary: `[audio ${input.bytes.byteLength} bytes]`,
          costCents: estimatedCost
        });
        return payload.text.trim();
      });
    }
  };
}

export { MAX_MEDIA_BYTES };
