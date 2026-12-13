import { z } from "zod";
import { createAiClient } from "../ai";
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
  const client = createAiClient({
    env: options.env,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs ?? 3_000
  });
  if (!client) return null;
  const timeoutMs = options.timeoutMs ?? 3_000;

  return {
    async classify(text: string): Promise<ParsedCommand | null> {
      try {
        const output = await client.chat({
          maxTokens: 120,
          timeoutMs,
          costCapCents: 3,
          json: true,
          messages: [
            { role: "system", content: systemPrompt() },
            { role: "user", content: text.slice(0, 500) }
          ]
        });
        const parsed = responseSchema.safeParse(extractJson(output));
        if (!parsed.success) return null;
        return {
          intent: parsed.data.intent as CommandIntent,
          args: parsed.data.args ?? {},
          confidence: "ai",
          matchedText: text
        };
      } catch {
        return null;
      }
    }
  };
}
