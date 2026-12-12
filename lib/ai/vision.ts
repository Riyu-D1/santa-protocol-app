import { z } from "zod";
import { createNebiusClient, nebiusVisionModel, toChatClient } from "./clients";
import { completeValidated } from "./complete";
import { AiRequestError, assertServer } from "./errors";
import { defaultAiLogger, type AiLogger } from "./log";
import { knownSecrets } from "./mask";
import type { ChatClient } from "./types";
import type { EnvSource } from "../config";

export const imageDescriptionSchema = z.object({
  summary: z.string().trim().min(1),
  tags: z.array(z.string()).transform((tags) =>
    tags
      .map((tag) => tag.trim().toLowerCase())
      .filter((tag) => tag.length > 0)
      .slice(0, 12)
  )
});

export type ImageDescription = z.infer<typeof imageDescriptionSchema>;

export interface DescribeImageOptions {
  env?: EnvSource;
  logger?: AiLogger;
  client?: ChatClient;
  model?: string;
  fetchImpl?: typeof fetch;
}

const DATA_IMAGE = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=]+)$/i;

export function toImageUrl(urlOrBase64: string): string {
  const value = urlOrBase64.trim();
  if (!value) throw new AiRequestError("describeImage", "Image input is empty");
  if (/^https?:\/\//i.test(value)) return value;

  const compact = value.replace(/\s+/g, "");
  const data = DATA_IMAGE.exec(compact);
  if (data) {
    const payload = data[2] ?? "";
    if (!payload) throw new AiRequestError("describeImage", "Image data URL is empty");
    return `data:${(data[1] ?? "image/jpeg").toLowerCase()};base64,${payload}`;
  }

  if (!/^[A-Za-z0-9+/=]+$/.test(compact) || compact.length < 8) {
    throw new AiRequestError("describeImage", "Image input must be an http(s) URL, a data URL, or base64");
  }
  return `data:image/jpeg;base64,${compact}`;
}

function visionInstruction(prompt: string): string {
  const instruction = prompt.trim() || "Describe this image.";
  return [
    "Describe the image for a Secret Santa wish profile.",
    "Return JSON only, no markdown, with keys summary and tags.",
    "summary: one or two short sentences in British English about the objects, colours and style.",
    "tags: short lowercase labels.",
    "Do not identify people by name.",
    `Instruction: ${instruction}`
  ].join("\n");
}

export async function describeImage(
  urlOrBase64: string,
  prompt: string,
  options: DescribeImageOptions = {}
): Promise<ImageDescription> {
  assertServer("describeImage");
  const imageUrl = toImageUrl(urlOrBase64);
  const env = options.env ?? process.env;
  const logger = options.logger ?? defaultAiLogger;

  let model = options.model;
  let client = options.client;
  let secrets = knownSecrets(env.NEBIUS_API_KEY);

  if (!model) model = nebiusVisionModel(env);
  if (!client) {
    const openai = createNebiusClient(env, options.fetchImpl);
    secrets = knownSecrets(env.NEBIUS_API_KEY, openai.apiKey);
    client = toChatClient(openai);
  }

  return completeValidated({
    op: "describeImage",
    client,
    model,
    logger,
    secrets,
    maxTokens: 400,
    schema: imageDescriptionSchema,
    summarise: (value) => value.summary,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: visionInstruction(prompt) },
          { type: "image_url", image_url: { url: imageUrl } }
        ]
      }
    ]
  });
}
