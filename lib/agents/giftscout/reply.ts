import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { NotImplementedError } from "../../types";

const persona = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "prompts/persona.md"), "utf8");

export const NEBIUS_REPLY_TIMEOUT_MS = 4_000;
const DEFAULT_NEBIUS_BASE = "https://api.tokenfactory.nebius.com/v1";

export interface ReplyMessage {
  role: "system" | "user" | "assistant";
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

export interface GiftScoutReplyOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}

const history: ReplyTelemetry[] = [];

export function lastReplyTelemetry(count: number): ReplyTelemetry[] {
  return history.slice(0, Math.max(0, count)).map((item) => ({ ...item }));
}

export function clearReplyTelemetry(): void {
  history.length = 0;
}

export function giftScoutSystemPrompt(): string {
  return persona;
}

function envValue(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

function chatCompletionsUrl(base: string): string {
  return `${base.replace(/\/+$/, "")}/chat/completions`;
}

function isTimeout(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = "name" in error ? String(error.name) : "";
  return name === "TimeoutError" || name === "AbortError";
}

function tokensPerSecond(completionTokens: number, latencyMs: number): number {
  if (completionTokens <= 0 || latencyMs <= 0) return 0;
  return Math.round((completionTokens * 1000) / latencyMs);
}

function record(telemetry: ReplyTelemetry, log?: (line: string) => void): ReplyResult["telemetry"] {
  history.unshift(telemetry);
  const line = `giftscout.reply provider=${telemetry.provider} model=${telemetry.model} latencyMs=${telemetry.latencyMs} tok/s=${telemetry.tokensPerSec}`;
  (log ?? console.info)(line);
  return telemetry;
}

interface ChatBody {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

async function completeChat(
  url: string,
  apiKey: string,
  model: string,
  request: ReplyRequest,
  timeoutMs: number,
  fetchImpl: typeof fetch,
  now: () => number
): Promise<{ text: string; promptTokens: number; completionTokens: number; latencyMs: number }> {
  const started = now();
  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: request.maxTokens ?? 180,
      messages: [{ role: "system", content: request.system }, ...request.messages]
    }),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) throw new Error(`model status ${response.status}`);
  const body = (await response.json()) as ChatBody;
  const text = body.choices?.[0]?.message?.content?.trim() ?? "";
  if (!text) throw new Error("model empty content");
  return {
    text,
    promptTokens: body.usage?.prompt_tokens ?? 0,
    completionTokens: body.usage?.completion_tokens ?? 0,
    latencyMs: Math.max(0, now() - started)
  };
}

type SharedReply = (request: ReplyRequest) => Promise<ReplyResult>;

async function sharedReply(): Promise<SharedReply | null> {
  try {
    const loaded = (await import("../../ai")) as { reply?: unknown };
    if (typeof loaded.reply !== "function") return null;
    const source = Function.prototype.toString.call(loaded.reply);
    if (source.includes("NotImplemented")) return null;
    return loaded.reply as SharedReply;
  } catch {
    return null;
  }
}

/**
 * Labelled adapter. `lib/ai.reply` is not implemented on this branch, so Gift Scout
 * calls Nebius `NEBIUS_MODEL_ID` first and uses OpenAI only after a 4 second timeout.
 */
export async function giftScoutReply(
  request: ReplyRequest,
  options: GiftScoutReplyOptions = {}
): Promise<ReplyResult | null> {
  const shared = await sharedReply();
  if (shared) {
    try {
      return await shared(request);
    } catch (error) {
      if (!(error instanceof NotImplementedError) && (error as { name?: string }).name !== "NotImplemented") {
        throw error;
      }
    }
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? NEBIUS_REPLY_TIMEOUT_MS;
  const nebiusKey = envValue("NEBIUS_API_KEY");
  const nebiusModel = envValue("NEBIUS_MODEL_ID");
  const nebiusBase = envValue("NEBIUS_BASE_URL") ?? DEFAULT_NEBIUS_BASE;

  if (!nebiusKey || !nebiusModel) return null;

  try {
    const nebius = await completeChat(
      chatCompletionsUrl(nebiusBase),
      nebiusKey,
      nebiusModel,
      request,
      timeoutMs,
      fetchImpl,
      now
    );
    const telemetry = record({
      provider: "nebius",
      model: nebiusModel,
      latencyMs: nebius.latencyMs,
      tokensPerSec: tokensPerSecond(nebius.completionTokens, nebius.latencyMs),
      promptTokens: nebius.promptTokens,
      completionTokens: nebius.completionTokens,
      at: new Date(now()).toISOString()
    });
    return { text: nebius.text, telemetry };
  } catch (error) {
    if (!isTimeout(error)) return null;
  }

  const openaiKey = envValue("OPENAI_API_KEY");
  const openaiModel = envValue("OPENAI_MODEL");
  if (!openaiKey || !openaiModel) return null;

  try {
    const openai = await completeChat(
      "https://api.openai.com/v1/chat/completions",
      openaiKey,
      openaiModel,
      request,
      timeoutMs,
      fetchImpl,
      now
    );
    const telemetry = record({
      provider: "openai-fallback",
      model: openaiModel,
      latencyMs: openai.latencyMs,
      tokensPerSec: tokensPerSecond(openai.completionTokens, openai.latencyMs),
      promptTokens: openai.promptTokens,
      completionTokens: openai.completionTokens,
      at: new Date(now()).toISOString()
    });
    return { text: openai.text, telemetry };
  } catch {
    return null;
  }
}
