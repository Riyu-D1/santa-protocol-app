import { createHash } from "node:crypto";
import { allowedEmoji } from "./copy";

export interface ConductorAiTelemetry {
  provider: "nebius" | "openai-fallback" | "mock";
  model: string;
  latencyMs: number;
  tokensPerSec: number;
  promptTokens: number;
  completionTokens: number;
  at: string;
}

export interface AiReplyInput {
  system: string;
  messages: Array<{ role: "user" | "assistant" | "system"; content: string }>;
  maxTokens?: number;
}

export interface AiReplyResult {
  text: string;
  telemetry: ConductorAiTelemetry;
}

type RealReply = (input: AiReplyInput) => Promise<AiReplyResult>;

function sentenceCap(text: string): string {
  const withoutMarkdown = text.replace(/[*_`#]/g, "").replace(/\s+/g, " ").trim();
  let keptApprovedEmoji = false;
  const normalized = [...withoutMarkdown]
    .filter((char) => {
      if (!/\p{Extended_Pictographic}/u.test(char)) return true;
      if ((allowedEmoji as readonly string[]).includes(char) && !keptApprovedEmoji) {
        keptApprovedEmoji = true;
        return true;
      }
      return false;
    })
    .join("");
  const matches = normalized.match(/[^.!?]+[.!?](?:\s|$)/g);
  if (!matches) return normalized.slice(0, 160);
  return matches.slice(0, 2).join(" ").trim().slice(0, 160);
}

async function loadW3Reply(): Promise<RealReply | null> {
  const aiModule = (await import("../../ai")) as unknown as { reply?: RealReply };
  return typeof aiModule.reply === "function" ? aiModule.reply : null;
}

export function mockConductorReply(input: AiReplyInput): AiReplyResult {
  void input;
  return {
    text: "I'm checking the list and the budget, my friend. Keep it secret; text STOP to leave.",
    telemetry: {
      provider: "mock",
      model: "MOCK-no-model",
      latencyMs: 0,
      tokensPerSec: 0,
      promptTokens: 0,
      completionTokens: 0,
      at: new Date().toISOString()
    }
  };
}

export async function conductorReply(input: AiReplyInput): Promise<AiReplyResult> {
  const realReply = await loadW3Reply();
  const result = realReply ? await realReply(input) : mockConductorReply(input);
  return { ...result, text: sentenceCap(result.text) };
}

export function conductorReplyCacheKey(gameId: string, senderPlayerId: string, text: string): string {
  const digest = createHash("sha256").update(`${senderPlayerId}:${text}`).digest("hex").slice(0, 16);
  return `game:${gameId}:conductor:group-answer:${digest}`;
}
