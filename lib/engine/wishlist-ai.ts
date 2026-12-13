import { z } from "zod";
import { createAiClient, type AiClientEnv } from "../ai";
import { normaliseWishText } from "../agents/interviewer/wishes";
import type { WishlistStructuringPort } from "./ports";

const responseSchema = z.object({
  item: z.string().min(1).max(300)
});

/**
 * Optional AI wishlist structuring. The deterministic normaliser always runs
 * first and remains the fallback; AI only tightens messy free text into one
 * concise item and is never required for the game to work.
 */
export function createAiWishlistStructurer(options: {
  env?: AiClientEnv;
  fetchImpl?: typeof fetch;
} = {}): WishlistStructuringPort | null {
  const client = createAiClient({ env: options.env, fetchImpl: options.fetchImpl, retries: 0 });
  if (!client) return null;
  return {
    async structure(text) {
      const output = await client.chat({
        maxTokens: 80,
        timeoutMs: 3_000,
        costCapCents: 4,
        json: true,
        messages: [
          {
            role: "system",
            content: "Rewrite a Secret Santa wish as one concise wishlist item. Preserve the sender's meaning. Return only JSON {\"item\":\"...\"}. Maximum 120 characters. No advice, no questions, no extra keys."
          },
          { role: "user", content: normaliseWishText(text, 500) }
        ]
      });
      const parsed = responseSchema.safeParse(JSON.parse(output));
      if (!parsed.success) return null;
      return normaliseWishText(parsed.data.item, 160) || null;
    }
  };
}
