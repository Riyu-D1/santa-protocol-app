import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { IdeaRequest, ScoutIdea } from "./types";

const persona = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "prompts/persona.md"), "utf8");

const ideaListSchema = z.object({
  ideas: z
    .array(
      z.object({
        title: z.string().min(1).max(80),
        why: z.string().min(1).max(180),
        est_price_minor: z.number().int().nonnegative()
      })
    )
    .min(3)
    .max(5)
});

function readKey(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  return JSON.parse(fenced?.[1] ?? text.trim());
}

function logGeneration(payload: { model: string; latencyMs: number; ideas: number; mock: boolean }): void {
  console.info(`giftscout.generate ${JSON.stringify(payload)}`);
}

async function completeOnce(model: string, apiKey: string, request: IdeaRequest, reminder: string): Promise<unknown> {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: `${persona}\n\n${reminder}` },
        {
          role: "user",
          content: JSON.stringify({
            budget_minor: request.budgetMinor,
            currency: request.currency,
            likes: request.likes,
            dislikes: request.dislikes,
            notes: request.notes,
            sizes: request.sizes,
            vision_summary: request.visionSummary
          })
        }
      ]
    }),
    signal: AbortSignal.timeout(12_000)
  });
  if (!response.ok) {
    throw new Error(`openai status ${response.status}`);
  }
  const body = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = body.choices?.[0]?.message?.content;
  if (!content) throw new Error("openai empty content");
  return extractJson(content);
}

/**
 * Labelled adapter. `lib/ai` does not export `structured()` yet, so Gift Scout
 * calls OpenAI JSON directly and retries once. Missing keys fall through to MOCK ideas.
 */
export async function generateLiveIdeas(request: IdeaRequest): Promise<ScoutIdea[] | null> {
  const apiKey = readKey("OPENAI_API_KEY");
  const model = readKey("OPENAI_MODEL");
  if (!apiKey || !model) return null;

  const started = Date.now();
  const reminder =
    'Reply with JSON {"ideas":[{"title":"","why":"","est_price_minor":0}]}. est_price_minor is an integer in minor units at or under the budget. Do not include urls or player names.';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const parsed = ideaListSchema.parse(
        await completeOnce(model, apiKey, request, attempt === 0 ? reminder : `${reminder} Return only valid JSON.`)
      );
      logGeneration({ model, latencyMs: Date.now() - started, ideas: parsed.ideas.length, mock: false });
      return parsed.ideas.map((idea) => ({
        title: idea.title.trim(),
        why: idea.why.trim(),
        est_price_minor: idea.est_price_minor,
        currency: request.currency.toLowerCase(),
        url: null,
        source: "llm",
        is_mock: false
      }));
    } catch (error) {
      const reason = error instanceof Error ? error.name : "Error";
      console.info(`giftscout.generate ${JSON.stringify({ model, attempt, error: reason })}`);
    }
  }
  return null;
}
