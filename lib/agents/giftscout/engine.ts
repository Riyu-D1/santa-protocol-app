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
        let generated = await withTimeout(options.generateIdeas(request).catch(() => null), timeoutMs);
        if (!generated) generated = await withTimeout(options.generateIdeas(request).catch(() => null), timeoutMs);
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
