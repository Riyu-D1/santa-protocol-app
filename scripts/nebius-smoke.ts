/**
 * Live Nebius chat smoke check. Sends one tiny OpenAI-compatible chat
 * completion and prints exactly one status line on stdout:
 *
 *   model=<id> latency_ms=<n> OK
 *   model=<id or unknown> latency_ms=<n> FAIL   (exit code nonzero)
 *
 *   pnpm exec tsx scripts/nebius-smoke.ts
 *
 * Requires NEBIUS_API_KEY and NEBIUS_MODEL_ID. NEBIUS_BASE_URL defaults to the
 * Nebius Token Factory endpoint when unset. stdout carries only the status
 * line. The script never prints secrets, keys, URLs, prompts, completion
 * content, env values, or error details.
 */
import { createNebiusReplyClient, toChatClient } from "../lib/ai/clients";
import { readContent } from "../lib/ai/complete";
import { nebiusReplyModel } from "../lib/ai/reply";

const TIMEOUT_MS = 10_000;
const MAX_TOKENS = 8;
const PROMPT = "Reply with exactly one word.";

function elapsedMs(started: number): number {
  return Math.max(0, Math.round(performance.now() - started));
}

async function main(): Promise<void> {
  const started = performance.now();
  let model = "unknown";
  try {
    model = nebiusReplyModel(process.env);
    const client = createNebiusReplyClient(process.env, undefined, TIMEOUT_MS);
    const chat = toChatClient(client);

    const response = await chat.chat.completions.create({
      model,
      messages: [{ role: "user", content: PROMPT }],
      temperature: 0,
      max_tokens: MAX_TOKENS
    });

    const text = readContent(response.choices[0]?.message?.content).trim();
    if (!text) throw new Error("Nebius smoke completion was empty");

    console.log(`model=${response.model?.trim() || model} latency_ms=${elapsedMs(started)} OK`);
  } catch {
    console.log(`model=${model} latency_ms=${elapsedMs(started)} FAIL`);
    process.exitCode = 1;
  }
}

main().catch(() => {
  console.log("model=unknown latency_ms=0 FAIL");
  process.exitCode = 1;
});
