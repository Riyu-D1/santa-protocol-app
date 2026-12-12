import type { ScoutIdea } from "./types";

function withoutLinks(ideas: ScoutIdea[]): ScoutIdea[] {
  return ideas.map((idea) => ({
    ...idea,
    url: null,
    source: idea.source === "search" ? "llm" : idea.source
  }));
}

/**
 * W6 owns `lib/agents/giftscout/luxor/` and `runGiftScoutInSandbox`.
 * Until that folder is merged, Gift Scout keeps plain ideas and does not invent links.
 */
export async function applyW6Sandbox(ideas: ScoutIdea[], budgetMinor: number, currency: string): Promise<ScoutIdea[]> {
  const specifier = "./luxor";
  try {
    const loaded = (await import(specifier)) as {
      runGiftScoutInSandbox?: (ideas: ScoutIdea[], budgetMinor: number, currency: string) => Promise<ScoutIdea[]>;
    };
    if (typeof loaded.runGiftScoutInSandbox !== "function") return withoutLinks(ideas);
    const listed = await loaded.runGiftScoutInSandbox(ideas, budgetMinor, currency);
    return listed.map((idea, index) => {
      const prior = ideas[index];
      const affordable = idea.est_price_minor <= budgetMinor && idea.est_price_minor >= 0;
      if (!affordable) return prior ? { ...prior, url: null } : { ...idea, url: null };
      return { ...idea, currency: currency.toLowerCase(), url: idea.url ?? null };
    });
  } catch {
    console.info("giftscout.sandbox skipped until W6 merges runGiftScoutInSandbox");
    return withoutLinks(ideas);
  }
}
