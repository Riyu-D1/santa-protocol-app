import { z } from "zod";
import type { AiIntentPort } from "./ports";
import type { CommandIntent, ParsedCommand } from "./types";

const intents = [
  "help",
  "stop",
  "start",
  "leave",
  "join",
  "name",
  "wish",
  "wishes",
  "clearWishes",
  "players",
  "status",
  "deleteMe",
  "budget",
  "date",
  "exclude",
  "include",
  "kick",
  "remind",
  "draw",
  "reopen",
  "cancel",
  "confirmCancel",
  "renameGame",
  "close",
  "showPairs"
] as const;

const responseSchema = z.object({
  intent: z.enum(intents),
  args: z.object({
    code: z.string().regex(/^[A-HJ-NP-Z2-9]{6}$/).optional(),
    name: z.string().max(80).optional(),
    wish: z.string().max(300).optional(),
    amountMinor: z.number().int().positive().max(10_000_000).optional(),
    currency: z.string().length(3).optional(),
    datePhrase: z.string().max(80).optional(),
    firstName: z.string().max(80).optional(),
    secondName: z.string().max(80).optional()
  }).partial().optional()
});

export interface AiIntentPortOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function readContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => {
    if (typeof part === "string") return part;
    if (part && typeof part === "object" && "text" in part && typeof part.text === "string") return part.text;
    return "";
  }).join("");
}

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new SyntaxError("not-json");
  if (text.slice(0, start).trim() || text.slice(end + 1).trim()) throw new SyntaxError("prose-around-json");
  return JSON.parse(text.slice(start, end + 1));
}

function systemPrompt(): string {
  return [
    "Classify one Secret Santa text message into exactly one fixed intent.",
    `Allowed intents: ${intents.join(", ")}.`,
    "Return only JSON in the form {\"intent\":\"draw\",\"args\":{}}.",
    "Never return prose, never invent commands, and use {} when there are no arguments.",
    "Use draw only for clear host readiness phrases such as go ahead, let's go or start the draw.",
    "Use start only for carrier opt-in, not for starting a draw."
  ].join("\n");
}

/**
 * Optional constrained AI intent fallback. The deterministic parser always
 * runs first; this adapter is inactive unless AI_API_KEY and AI_MODEL are set.
 * It uses the vendor-neutral OpenAI-compatible AI_BASE_URL contract, returns
 * only the fixed JSON enum, and stays inside one overall three-second budget
 * including its single retry.
 */
export function createAiIntentPort(options: AiIntentPortOptions = {}): AiIntentPort | null {
  const env = options.env ?? process.env;
  const apiKey = env.AI_API_KEY;
  const model = env.AI_MODEL;
  const configuredBaseUrl = env.AI_BASE_URL;
  if (!apiKey || !model || !configuredBaseUrl) return null;
  const baseUrl = configuredBaseUrl.replace(/\/$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 3_000;

  return {
    async classify(text: string): Promise<ParsedCommand | null> {
      const deadline = Date.now() + timeoutMs;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) return null;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), remaining);
        try {
          const response = await fetchImpl(`${baseUrl}/chat/completions`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${apiKey}`
            },
            body: JSON.stringify({
              model,
              temperature: 0,
              max_tokens: 120,
              response_format: { type: "json_object" },
              messages: [
                { role: "system", content: systemPrompt() },
                { role: "user", content: text.slice(0, 500) }
              ]
            }),
            signal: controller.signal
          });
          if (!response.ok) return null;
          const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> };
          const parsed = responseSchema.safeParse(extractJson(readContent(payload.choices?.[0]?.message?.content)));
          if (!parsed.success) continue;
          return {
            intent: parsed.data.intent as CommandIntent,
            args: parsed.data.args ?? {},
            confidence: "ai",
            matchedText: text
          };
        } catch {
          if (controller.signal.aborted) return null;
        } finally {
          clearTimeout(timer);
        }
      }
      return null;
    }
  };
}
