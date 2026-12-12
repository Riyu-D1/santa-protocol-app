import { z } from "zod";
import { AiRequestError, type AiOperation } from "./errors";
import { defaultAiLogger, elapsedMs, writeAiLog, type AiLogger } from "./log";
import { maskSummary, safeErrorMessage } from "./mask";
import type { ChatClient, ChatMessage } from "./types";

export function readContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && "text" in part && typeof part.text === "string") return part.text;
      return "";
    })
    .join("");
}

export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const body = fenced?.[1] ?? trimmed;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end <= start) {
    throw new SyntaxError("Response was not JSON");
  }
  return JSON.parse(body.slice(start, end + 1));
}

function formatIssues(error: z.ZodError): string {
  const text = error.issues
    .slice(0, 5)
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "(root)";
      return `${path}: ${issue.message}`;
    })
    .join("; ");
  return text || "Response did not match the schema";
}

export async function completeValidated<T>(args: {
  op: AiOperation;
  client: ChatClient;
  model: string;
  messages: ChatMessage[];
  schema: z.ZodType<T>;
  logger?: AiLogger;
  secrets?: readonly string[];
  responseFormat?: { type: "json_object" };
  maxTokens?: number;
  summarise?: (value: T) => string;
}): Promise<T> {
  const logger = args.logger ?? defaultAiLogger;
  const secrets = args.secrets ?? [];
  const started = performance.now();
  let messages = args.messages;
  let lastError = "Response was not JSON";

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let content = "";
    try {
      const response = await args.client.chat.completions.create({
        model: args.model,
        messages,
        temperature: 0.2,
        max_tokens: args.maxTokens ?? 600,
        response_format: args.responseFormat
      });
      content = readContent(response.choices[0]?.message?.content);
    } catch (error) {
      const message = safeErrorMessage(error, secrets);
      writeAiLog(
        logger,
        { op: args.op, model: args.model, latencyMs: elapsedMs(started), summary: message, error: message },
        secrets
      );
      throw new AiRequestError(args.op, message);
    }

    try {
      const validated = args.schema.safeParse(extractJson(content));
      if (validated.success) {
        const summary = args.summarise ? args.summarise(validated.data) : JSON.stringify(validated.data);
        writeAiLog(logger, { op: args.op, model: args.model, latencyMs: elapsedMs(started), summary }, secrets);
        return validated.data;
      }
      lastError = formatIssues(validated.error);
    } catch {
      lastError = "Response was not JSON";
    }

    if (attempt === 0) {
      const reason = maskSummary(lastError, secrets);
      messages = [
        ...messages,
        {
          role: "user",
          content: `That reply failed validation (${reason}). Return only one JSON object, with no markdown.`
        }
      ];
    }
  }

  const message = maskSummary(`${args.op} failed validation after one retry: ${lastError}`, secrets);
  writeAiLog(
    logger,
    { op: args.op, model: args.model, latencyMs: elapsedMs(started), summary: message, error: message },
    secrets
  );
  throw new AiRequestError(args.op, message);
}

export function schemaKeyHint(schema: z.ZodType): string | undefined {
  if (!(schema instanceof z.ZodObject)) return undefined;
  const keys = Object.keys(schema.shape);
  if (keys.length === 0) return undefined;
  return `Use these JSON keys: ${keys.join(", ")}.`;
}
