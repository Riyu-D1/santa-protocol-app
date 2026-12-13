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
  return Promise.race([
    work,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs))
  ]);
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
      return `Safest ideas within ${budget}: ${ideaText}. Text HELP for help or LEAVE to leave.`;
    }
  };
}

export const deterministicGiftFallback = copy.giftFallback;

interface AiIdeasResponse {
  ideas?: unknown;
}

/** Optional OpenAI-compatible idea provider, constrained to JSON strings and an overall eight-second budget. */
export function createAiGiftIdeaProvider(options: {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
} = {}): EngineGiftScoutOptions["generateIdeas"] | null {
  const env = options.env ?? process.env;
  const apiKey = env.AI_API_KEY;
  const model = env.AI_MODEL;
  if (!apiKey || !model) return null;
  const baseUrl = (env.AI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? IDEA_TIMEOUT_MS;

  return async (request) => {
    const deadline = Date.now() + timeoutMs;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return null;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), remaining);
      try {
        const response = await fetchImpl(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            temperature: 0.2,
            max_tokens: 180,
            response_format: { type: "json_object" },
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
          }),
          signal: controller.signal
        });
        if (!response.ok) return null;
        const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> };
        const content = payload.choices?.[0]?.message?.content;
        const text = typeof content === "string" ? content : "";
        const parsed = JSON.parse(text) as AiIdeasResponse;
        if (!Array.isArray(parsed.ideas) || parsed.ideas.some((idea) => typeof idea !== "string")) continue;
        return parsed.ideas as string[];
      } catch {
        if (controller.signal.aborted) return null;
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  };
}
