import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { NotImplementedError } from "../../types";
import * as aiModule from "../../ai";

/**
 * LABEL: stand-in for `lib/ai.reply()` until that agent lands it.
 * Nebius `NEBIUS_MODEL_ID` first, OpenAI only after a 4s timeout or a Nebius error.
 * Telemetry is taken from the completion usage and the wall clock, never hardcoded.
 * `lib/config` does not know `NEBIUS_MODEL_ID` yet, so this reads `process.env` directly.
 */

export const NEBIUS_REPLY_TIMEOUT_MS = 4000;
export const REPLY_MAX_TOKENS = 120;

export interface ReplyMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ReplyRequest {
  system: string;
  messages: ReplyMessage[];
  maxTokens?: number;
}

export interface ReplyTelemetry {
  provider: "nebius" | "openai-fallback";
  model: string;
  latencyMs: number;
  tokensPerSec: number;
  promptTokens: number;
  completionTokens: number;
  at: string;
}

export interface ReplyResult {
  text: string;
  telemetry: ReplyTelemetry;
}

export interface HotPathOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
  now?: () => number;
  skipUpstream?: boolean;
}

type ReplyFn = (input: ReplyRequest) => Promise<ReplyResult>;

const history: ReplyTelemetry[] = [];

export function lastTelemetry(n: number): ReplyTelemetry[] {
  return history.slice(-Math.max(0, n)).reverse();
}

export function resetTelemetry(): void {
  history.length = 0;
}

export function interviewerSystemPrompt(): string {
  const path = join(dirname(fileURLToPath(import.meta.url)), "prompt.md");
  return `${readFileSync(path, "utf8").trim()}\n\nOutput only the bubble text.`;
}

function chatCompletionsUrl(base: string): string {
  const trimmed = base.replace(/\/$/, "");
  return trimmed.endsWith("/chat/completions") ? trimmed : `${trimmed}/chat/completions`;
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

interface CompletionBody {
  model?: unknown;
  choices?: Array<{ message?: { content?: unknown } }>;
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
}

function asCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
}

async function complete(args: {
  url: string;
  apiKey: string;
  model: string;
  provider: ReplyTelemetry["provider"];
  input: ReplyRequest;
  timeoutMs: number;
  fetchImpl: typeof fetch;
  now: () => number;
}): Promise<ReplyResult> {
  const started = args.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), args.timeoutMs);
  try {
    const response = await args.fetchImpl(args.url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${args.apiKey}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        model: args.model,
        max_tokens: args.input.maxTokens ?? REPLY_MAX_TOKENS,
        messages: [{ role: "system", content: args.input.system }, ...args.input.messages]
      }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`${args.provider}_http_${response.status}`);
    const body = (await response.json()) as CompletionBody;
    const text = body.choices?.[0]?.message?.content;
    if (typeof text !== "string" || text.trim() === "") throw new Error(`${args.provider}_empty`);
    const latencyMs = Math.max(0, args.now() - started);
    const promptTokens = asCount(body.usage?.prompt_tokens);
    const completionTokens = asCount(body.usage?.completion_tokens);
    const telemetry: ReplyTelemetry = {
      provider: args.provider,
      model: typeof body.model === "string" && body.model.trim() ? body.model : args.model,
      latencyMs,
      tokensPerSec: latencyMs > 0 ? Math.round((completionTokens * 1000) / latencyMs) : 0,
      promptTokens,
      completionTokens,
      at: new Date().toISOString()
    };
    return { text: text.trim(), telemetry };
  } catch (error) {
    if (isAbort(error)) throw new Error(`${args.provider}_timeout`);
    throw error instanceof Error ? new Error(error.message) : new Error(`${args.provider}_failed`);
  } finally {
    clearTimeout(timer);
  }
}

export async function replyViaHotPath(input: ReplyRequest, options: HotPathOptions = {}): Promise<ReplyResult> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? NEBIUS_REPLY_TIMEOUT_MS;
  const modelId = env.NEBIUS_MODEL_ID || env.NEBIUS_TEXT_MODEL;
  const base = env.NEBIUS_BASE_URL || "https://api.tokenfactory.nebius.com/v1";

  if (env.NEBIUS_API_KEY && modelId) {
    try {
      const result = await complete({
        url: chatCompletionsUrl(base),
        apiKey: env.NEBIUS_API_KEY,
        model: modelId,
        provider: "nebius",
        input,
        timeoutMs,
        fetchImpl,
        now
      });
      history.push(result.telemetry);
      return result;
    } catch {
      // OpenAI is the only fallback, after Nebius times out or errors.
    }
  }

  if (!env.OPENAI_API_KEY || !env.OPENAI_MODEL) {
    throw new Error("No Nebius or OpenAI reply credentials");
  }

  const result = await complete({
    url: "https://api.openai.com/v1/chat/completions",
    apiKey: env.OPENAI_API_KEY,
    model: env.OPENAI_MODEL,
    provider: "openai-fallback",
    input,
    timeoutMs,
    fetchImpl,
    now
  });
  history.push(result.telemetry);
  return result;
}

export async function reply(input: ReplyRequest, options?: HotPathOptions): Promise<ReplyResult> {
  if (!options?.skipUpstream) {
    const upstream = (aiModule as { reply?: unknown }).reply;
    if (typeof upstream === "function") {
      try {
        return await (upstream as ReplyFn)(input);
      } catch (error) {
        if (!(error instanceof NotImplementedError)) throw error;
      }
    }
  }
  return replyViaHotPath(input, options);
}

export function telemetrySummary(telemetry: ReplyTelemetry | null): string {
  if (!telemetry) return "provider=none";
  return `provider=${telemetry.provider} model=${telemetry.model} latencyMs=${telemetry.latencyMs} tok/s=${telemetry.tokensPerSec}`;
}
