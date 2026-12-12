import type { EnvSource } from "../config";
import { requireEnv } from "../config";
import { createNebiusReplyClient, createOpenAIClient, toChatClient } from "./clients";
import { readContent } from "./complete";
import { AiRequestError, assertServer } from "./errors";
import { defaultAiLogger, writeAiLog, type AiLogger } from "./log";
import { knownSecrets, safeErrorMessage } from "./mask";
import { recordTelemetry, type ReplyProvider, type Telemetry } from "./telemetry";
import type { ChatClient, ChatCompletionRequest, ChatCompletionResponse, ChatMessage } from "./types";

export const REPLY_TIMEOUT_MS = 4_000;
const DEFAULT_MAX_TOKENS = 120;
const MAX_REPLY_TOKENS = 256;

export interface ReplyMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ReplyRequest {
  system: string;
  messages: ReplyMessage[];
  maxTokens?: number;
}

export interface ReplyResult {
  text: string;
  telemetry: Telemetry;
}

export interface ReplyOptions {
  env?: EnvSource;
  logger?: AiLogger;
  nebius?: ChatClient;
  openai?: ChatClient;
  timeoutMs?: number;
  now?: () => number;
  fetchImpl?: typeof fetch;
}

export function nebiusReplyModel(source: EnvSource = process.env): string {
  const model = source.NEBIUS_MODEL_ID?.trim() || source.NEBIUS_TEXT_MODEL?.trim();
  if (!model) throw new Error("Missing required environment variables: NEBIUS_MODEL_ID");
  return model;
}

function openAiReplyModel(source: EnvSource): string {
  return requireEnv(["OPENAI_MODEL"], source).OPENAI_MODEL;
}

function buildMessages(request: ReplyRequest): ChatMessage[] {
  const messages: ChatMessage[] = [];
  const system = request.system.trim();
  if (system) messages.push({ role: "system", content: system });
  for (const message of request.messages) {
    const content = message.content.trim();
    if (!content) continue;
    messages.push({ role: message.role, content });
  }
  if (!messages.some((message) => message.role === "user" || message.role === "assistant")) {
    throw new AiRequestError("reply", "Reply needs a user message");
  }
  return messages;
}

function tokenCount(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function ratePerSecond(completionTokens: number, latencyMs: number): number {
  if (completionTokens <= 0 || latencyMs <= 0) return 0;
  return Number(((completionTokens / latencyMs) * 1000).toFixed(1));
}

function callWithTimeout(
  client: ChatClient,
  body: ChatCompletionRequest,
  timeoutMs: number
): Promise<ChatCompletionResponse> {
  const pending = client.chat.completions.create(body);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(Object.assign(new Error(`Nebius reply timed out after ${timeoutMs} ms`), { name: "TimeoutError" }));
    }, timeoutMs);
    pending.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

export async function reply(request: ReplyRequest, options: ReplyOptions = {}): Promise<ReplyResult> {
  assertServer("reply");
  const env = options.env ?? process.env;
  const logger = options.logger ?? defaultAiLogger;
  const timeoutMs = options.timeoutMs ?? REPLY_TIMEOUT_MS;
  const readNow = options.now ?? (() => performance.now());
  const maxTokens = Math.min(
    MAX_REPLY_TOKENS,
    Math.max(1, request.maxTokens ?? DEFAULT_MAX_TOKENS)
  );
  const messages = buildMessages(request);
  const nebiusModel = nebiusReplyModel(env);
  let secrets = knownSecrets(env.NEBIUS_API_KEY, env.OPENAI_API_KEY);

  let nebius = options.nebius;
  if (!nebius) {
    const client = createNebiusReplyClient(env, options.fetchImpl, timeoutMs);
    secrets = knownSecrets(env.NEBIUS_API_KEY, env.OPENAI_API_KEY, client.apiKey);
    nebius = toChatClient(client);
  }

  const started = readNow();
  const nebiusBody: ChatCompletionRequest = {
    model: nebiusModel,
    messages,
    temperature: 0.3,
    max_tokens: maxTokens
  };

  try {
    const response = await callWithTimeout(nebius, nebiusBody, timeoutMs);
    const text = readContent(response.choices[0]?.message?.content).trim();
    if (!text) throw new Error("Nebius reply was empty");
    return finish(logger, secrets, "nebius", response.model?.trim() || nebiusModel, response, started, readNow);
  } catch (error) {
    const fallbackModel = openAiReplyModel(env);
    let openai = options.openai;
    if (!openai) {
      const client = createOpenAIClient(env, options.fetchImpl, 8_000, 0);
      secrets = knownSecrets(...secrets, client.apiKey);
      openai = toChatClient(client);
    }
    try {
      const response = await openai.chat.completions.create({
        model: fallbackModel,
        messages,
        temperature: 0.3,
        max_tokens: maxTokens
      });
      const text = readContent(response.choices[0]?.message?.content).trim();
      if (!text) throw new AiRequestError("reply", "OpenAI fallback reply was empty");
      return finish(
        logger,
        secrets,
        "openai-fallback",
        response.model?.trim() || fallbackModel,
        response,
        started,
        readNow,
        safeErrorMessage(error, secrets)
      );
    } catch (fallbackError) {
      if (fallbackError instanceof AiRequestError) throw fallbackError;
      throw new AiRequestError("reply", safeErrorMessage(fallbackError, secrets));
    }
  }
}

function finish(
  logger: AiLogger,
  secrets: string[],
  provider: ReplyProvider,
  model: string,
  response: ChatCompletionResponse,
  started: number,
  readNow: () => number,
  error?: string
): ReplyResult {
  const text = readContent(response.choices[0]?.message?.content).trim();
  const latencyMs = Math.max(1, Math.round(readNow() - started));
  const promptTokens = tokenCount(response.usage?.prompt_tokens);
  const completionTokens = tokenCount(response.usage?.completion_tokens);
  const telemetry: Telemetry = {
    provider,
    model,
    latencyMs,
    tokensPerSec: ratePerSecond(completionTokens, latencyMs),
    promptTokens,
    completionTokens,
    at: new Date().toISOString()
  };
  recordTelemetry(telemetry);
  writeAiLog(
    logger,
    {
      op: "reply",
      provider,
      model,
      latencyMs,
      tokensPerSec: telemetry.tokensPerSec,
      summary: text,
      error
    },
    secrets
  );
  return { text, telemetry };
}
