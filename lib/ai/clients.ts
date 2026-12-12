import OpenAI from "openai";
import { requireEnv, type EnvSource } from "../config";
import type { ChatClient, ChatCompletionRequest, TranscriptionClient } from "./types";

export const DEFAULT_NEBIUS_BASE_URL = "https://api.tokenfactory.nebius.com/v1/";

const CHAT_TIMEOUT_MS = 60_000;
const TRANSCRIBE_TIMEOUT_MS = 120_000;

export interface NebiusConnection {
  apiKey: string;
  baseURL: string;
}

export function nebiusConnection(source: EnvSource = process.env): NebiusConnection {
  const env = requireEnv(["NEBIUS_API_KEY"], source);
  return {
    apiKey: env.NEBIUS_API_KEY,
    baseURL: env.NEBIUS_BASE_URL ?? DEFAULT_NEBIUS_BASE_URL
  };
}

export function nebiusVisionModel(source: EnvSource = process.env): string {
  return requireEnv(["NEBIUS_VISION_MODEL"], source).NEBIUS_VISION_MODEL;
}

export function createNebiusClient(source: EnvSource = process.env, fetchImpl?: typeof fetch): OpenAI {
  const { apiKey, baseURL } = nebiusConnection(source);
  return new OpenAI({
    apiKey,
    baseURL,
    timeout: CHAT_TIMEOUT_MS,
    maxRetries: 1,
    logLevel: "off",
    ...(fetchImpl ? { fetch: fetchImpl } : {})
  });
}

export function createOpenAIClient(
  source: EnvSource = process.env,
  fetchImpl?: typeof fetch,
  timeout = CHAT_TIMEOUT_MS,
  maxRetries = 1
): OpenAI {
  const { OPENAI_API_KEY } = requireEnv(["OPENAI_API_KEY"], source);
  return new OpenAI({
    apiKey: OPENAI_API_KEY,
    timeout,
    maxRetries,
    logLevel: "off",
    ...(fetchImpl ? { fetch: fetchImpl } : {})
  });
}

export function createNebiusReplyClient(
  source: EnvSource = process.env,
  fetchImpl?: typeof fetch,
  timeoutMs = 4_000
): OpenAI {
  const { apiKey, baseURL } = nebiusConnection(source);
  return new OpenAI({
    apiKey,
    baseURL,
    timeout: timeoutMs,
    maxRetries: 0,
    logLevel: "off",
    ...(fetchImpl ? { fetch: fetchImpl } : {})
  });
}

export function createTranscriptionClient(source: EnvSource = process.env, fetchImpl?: typeof fetch): OpenAI {
  return createOpenAIClient(source, fetchImpl, TRANSCRIBE_TIMEOUT_MS);
}

export function toChatClient(client: OpenAI): ChatClient {
  return {
    chat: {
      completions: {
        async create(body: ChatCompletionRequest) {
          const completion = await client.chat.completions.create({
            model: body.model,
            messages: body.messages as unknown as OpenAI.Chat.ChatCompletionMessageParam[],
            temperature: body.temperature,
            max_tokens: body.max_tokens,
            response_format: body.response_format,
            stream: false
          });
          return {
            model: completion.model,
            usage: completion.usage
              ? {
                  prompt_tokens: completion.usage.prompt_tokens,
                  completion_tokens: completion.usage.completion_tokens
                }
              : undefined,
            choices: completion.choices.map((choice) => ({
              message: { content: choice.message.content }
            }))
          };
        }
      }
    }
  };
}

export function toTranscriptionClient(client: OpenAI): TranscriptionClient {
  return {
    async transcribe(file, model) {
      const result = await client.audio.transcriptions.create({
        file,
        model,
        response_format: "json"
      });
      return typeof result === "string" ? result : result.text;
    }
  };
}
