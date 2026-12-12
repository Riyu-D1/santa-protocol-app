import { z } from "zod";
import type { EnvSource } from "../config";
import { createNebiusClient, createOpenAIClient, toChatClient } from "./clients";
import { completeValidated, schemaKeyHint } from "./complete";
import { AiRequestError, assertServer } from "./errors";
import { defaultAiLogger, type AiLogger } from "./log";
import { knownSecrets } from "./mask";
import type { ChatClient } from "./types";

export interface StructuredRequest {
  model: string;
  prompt: string;
  system?: string;
  provider?: "openai" | "nebius";
}

export interface StructuredOptions {
  env?: EnvSource;
  logger?: AiLogger;
  client?: ChatClient;
  fetchImpl?: typeof fetch;
}

export async function structured<T>(
  schema: z.ZodType<T>,
  request: StructuredRequest,
  options: StructuredOptions = {}
): Promise<T> {
  assertServer("structured");
  const model = request.model.trim();
  const prompt = request.prompt.trim();
  if (!model) throw new AiRequestError("structured", "Model id is required");
  if (!prompt) throw new AiRequestError("structured", "Prompt is required");

  const env = options.env ?? process.env;
  const logger = options.logger ?? defaultAiLogger;
  const provider = request.provider ?? "openai";
  let client = options.client;
  let secrets = knownSecrets(env.NEBIUS_API_KEY, env.OPENAI_API_KEY);

  if (!client) {
    const openai = provider === "nebius" ? createNebiusClient(env, options.fetchImpl) : createOpenAIClient(env, options.fetchImpl);
    secrets = knownSecrets(env.NEBIUS_API_KEY, env.OPENAI_API_KEY, openai.apiKey);
    client = toChatClient(openai);
  }

  const system = [request.system?.trim(), "Return a single JSON object and no markdown.", schemaKeyHint(schema)]
    .filter((part): part is string => Boolean(part))
    .join("\n");

  return completeValidated({
    op: "structured",
    client,
    model,
    logger,
    secrets,
    maxTokens: 800,
    responseFormat: provider === "openai" ? { type: "json_object" } : undefined,
    schema,
    messages: [
      { role: "system", content: system },
      { role: "user", content: prompt }
    ]
  });
}
