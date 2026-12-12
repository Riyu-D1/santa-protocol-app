import { stripMarkdown } from "./format";
import { generateLiveIdeas } from "./structured";
import type { IdeaGenerator, IdeaRequest, ScoutIdea } from "./types";

function tidy(value: string): string {
  return stripMarkdown(value).slice(0, 160);
}

function pricesUnder(budgetMinor: number, count: number): number[] {
  const weights = [0.45, 0.3, 0.22, 0.16, 0.1];
  return weights.slice(0, count).map((weight) => {
    if (budgetMinor <= 0) return 0;
    return Math.max(1, Math.min(budgetMinor, Math.floor(budgetMinor * weight)));
  });
}

function titleFor(seeds: string[], index: number): string {
  const seed = seeds[index];
  if (seed) return seed;
  const base = seeds[0] ?? "a small treat";
  if (index === seeds.length) return `A smaller ${base}`;
  return `A practical ${base}`;
}

export function mockIdeasFromWishes(request: IdeaRequest): ScoutIdea[] {
  const blocked = new Set(request.dislikes.map((item) => item.trim().toLowerCase()));
  const likes = [...new Set(request.likes.map((item) => tidy(item)).filter((item) => item.length > 0))].filter(
    (item) => !blocked.has(item.toLowerCase())
  );
  const seeds = likes.length > 0 ? likes.slice(0, 5) : ["A small treat they would actually use", "A practical extra", "Something cosy for the morning"];
  const count = Math.min(5, Math.max(3, seeds.length));
  const prices = pricesUnder(request.budgetMinor, count);
  const currency = request.currency.toLowerCase();
  const thinList = likes.length === 0;

  return Array.from({ length: count }, (_, index) => {
    const title = tidy(titleFor(seeds, index)) || "A small treat";
    const why = thinList
      ? "The wish list is still thin, so this stays inside the budget."
      : `They mentioned ${title}, and this stays inside the budget.`;
    return {
      title,
      why,
      est_price_minor: prices[index] ?? 0,
      currency,
      url: null,
      source: "llm" as const,
      is_mock: true
    };
  });
}

function accept(idea: ScoutIdea, budgetMinor: number, currency: string): ScoutIdea | null {
  if (!Number.isInteger(idea.est_price_minor) || idea.est_price_minor < 0 || idea.est_price_minor > budgetMinor) {
    return null;
  }
  const title = tidy(idea.title);
  const why = tidy(idea.why);
  if (!title || !why) return null;
  return {
    title,
    why,
    est_price_minor: idea.est_price_minor,
    currency,
    url: null,
    source: idea.source === "search" ? "llm" : idea.source,
    is_mock: idea.is_mock
  };
}

export function enforceBudget(ideas: ScoutIdea[], request: IdeaRequest): ScoutIdea[] {
  const currency = request.currency.toLowerCase();
  const kept: ScoutIdea[] = [];
  for (const idea of ideas) {
    const accepted = accept(idea, request.budgetMinor, currency);
    if (!accepted) continue;
    if (kept.some((item) => item.title.toLowerCase() === accepted.title.toLowerCase())) continue;
    kept.push(accepted);
    if (kept.length === 5) break;
  }

  if (kept.length >= 3) return kept;

  for (const filler of mockIdeasFromWishes(request)) {
    if (kept.length >= 3) break;
    if (kept.some((item) => item.title.toLowerCase() === filler.title.toLowerCase())) continue;
    const accepted = accept(filler, request.budgetMinor, currency);
    if (accepted) kept.push({ ...accepted, is_mock: true });
  }
  return kept.slice(0, 5);
}

export const generateIdeas: IdeaGenerator = async (request) => {
  const live = await generateLiveIdeas(request);
  if (live && live.length > 0) return enforceBudget(live, request);
  console.info(`giftscout.generate ${JSON.stringify({ mock: true, reason: "no_model", ideas: "MOCK" })}`);
  return mockIdeasFromWishes(request);
};
