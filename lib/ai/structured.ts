import type { z } from "zod";
import { createAiClient, type AiClient, type AiClientEnv, type AiLogger } from "./client";

export interface StructuredOptions {
  env?: AiClientEnv;
  client?: AiClient;
  fetchImpl?: typeof fetch;
  logger?: AiLogger;
  maxTokens?: number;
  costCapCents?: number;
}

/** Validate one JSON-only structured completion against a zod schema. */
export async function structured<T>(
  schema: z.ZodType<T>,
  request: { model?: string; prompt: string; system?: string },
  options: StructuredOptions = {}
): Promise<T> {
  const client = options.client ?? createAiClient({ env: options.env, fetchImpl: options.fetchImpl, logger: options.logger });
  if (!client) throw new Error("AI client is not configured");
  const output = await client.chat({
    model: request.model,
    maxTokens: options.maxTokens ?? 800,
    costCapCents: options.costCapCents,
    json: true,
    messages: [
      { role: "system", content: `${request.system ?? "Return only valid JSON."}\nReturn a single JSON object and no markdown.` },
      { role: "user", content: request.prompt }
    ]
  });
  return schema.parse(JSON.parse(output));
}
