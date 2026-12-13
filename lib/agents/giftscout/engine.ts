import { z } from "zod";
import { createAiClient } from "../../ai";
import type { GiftScoutPort } from "../../engine/ports";
import { copy, formatMoney } from "../../engine/copy";

const IDEA_TIMEOUT_MS = 8_000;

export interface EngineGiftIdeaRequest {
  question: string;
  wishlist: readonly string[];
  budgetMinor: number | null;
  currency: string;
  receiverName: string;
}

export interface EngineGiftScoutOptions {
  /** Optional constrained idea provider. It must return short idea phrases, never prose or links. */
  generateIdeas?: (request: EngineGiftIdeaRequest) => Promise<readonly string[] | null>;
  timeoutMs?: number;
}

function cleanIdea(idea: string): string {
  return idea.replace(/https?:\/\/\S+/gi, "").replace(/[*_`#[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
}

async function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      work,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Budget-aware Gift Scout boundary for the conversation engine. The core path
 * is deterministic: exact wishlist entries become the safest suggestions when
 * no AI provider is configured. An optional provider may improve the list but
 * is hard-limited and retried once, never blocking the conversation loop.
 */
export function createEngineGiftScout(options: EngineGiftScoutOptions = {}): GiftScoutPort {
  const timeoutMs = options.timeoutMs ?? IDEA_TIMEOUT_MS;
  return {
    async answerQuestion(input) {
      let ideas = input.wishlist.map(cleanIdea).filter(Boolean).slice(0, 3);
      if (options.generateIdeas) {
        const request: EngineGiftIdeaRequest = {
          question: input.question,
          wishlist: input.wishlist,
          budgetMinor: input.budgetMinor,
          currency: input.currency,
          receiverName: input.receiver.name ?? "your receiver"
        };
        const deadline = Date.now() + timeoutMs;
        let generated = await withTimeout(options.generateIdeas(request).catch(() => null), Math.max(1, deadline - Date.now()));
        if (!generated && deadline - Date.now() > 0) {
          generated = await withTimeout(options.generateIdeas(request).catch(() => null), deadline - Date.now());
        }
        if (generated?.length) ideas = generated.map(cleanIdea).filter(Boolean).slice(0, 3);
      }
      if (ideas.length === 0) return null;
      const budget = input.budgetMinor === null ? "the agreed budget" : formatMoney(input.budgetMinor, input.currency);
      const ideaText = ideas.join("; ");
      return { text: `Safest ideas within ${budget}: ${ideaText}. Text HELP for help or LEAVE to leave.`, ideaCount: ideas.length };
    }
  };
}

export const deterministicGiftFallback = copy.giftFallback;

const aiIdeasSchema = z.object({ ideas: z.array(z.string().max(120)).max(3) });

/** Optional OpenAI-compatible idea provider constrained to JSON strings; the shared vendor-neutral client owns transport, caps and retry policy. */
export function createAiGiftIdeaProvider(options: {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
} = {}): EngineGiftScoutOptions["generateIdeas"] | null {
  const timeoutMs = options.timeoutMs ?? 3_500;
  const client = createAiClient({ env: options.env, fetchImpl: options.fetchImpl, timeoutMs, retries: 0 });
  if (!client) return null;

  return async (request) => {
    try {
      const output = await client.chat({
        maxTokens: 180,
        timeoutMs,
        costCapCents: 8,
        json: true,
        messages: [
          {
            role: "system",
            content: "Suggest at most three Secret Santa gift ideas. Return only JSON {\"ideas\":[\"idea\"]}. Ideas must be short noun phrases, budget-aware, with no links, no prices invented, no prose."
          },
          {
            role: "user",
            content: JSON.stringify({
              question: request.question.slice(0, 300),
              wishlist: request.wishlist.slice(0, 8),
              budgetMinor: request.budgetMinor,
              currency: request.currency
            })
          }
        ]
      });
      const parsed = aiIdeasSchema.safeParse(JSON.parse(output));
      return parsed.success ? parsed.data.ideas : null;
    } catch {
      return null;
    }
  };
}
