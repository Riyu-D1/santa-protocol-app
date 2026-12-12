import "server-only";

import { giftScoutInputSchema } from "./input";
import { runLiveGiftScout, type LiveGiftScoutOptions } from "./live";
import { runMockGiftScout } from "./mock";
import type { GiftScoutInput, GiftScoutRunOptions, GiftScoutRunResult } from "./types";

export function hasUsableLuxorApiKey(value = process.env.LUXOR_API_KEY): boolean {
  return typeof value === "string" && /^(?:lx|tk)_[A-Za-z0-9][A-Za-z0-9_-]*/.test(value);
}

export async function runGiftScoutInSandbox(
  rawInput: GiftScoutInput,
  options: GiftScoutRunOptions & LiveGiftScoutOptions = {}
): Promise<GiftScoutRunResult> {
  const input = giftScoutInputSchema.parse(rawInput);
  const envMode = process.env.LUXOR_MODE?.toLowerCase();
  const configuredMode = options.mode ?? (envMode === "live" || envMode === "mock" ? envMode : "auto");

  if (configuredMode === "mock" || !hasUsableLuxorApiKey()) {
    return runMockGiftScout(input);
  }

  return runLiveGiftScout(input, options);
}

export { runMockGiftScout } from "./mock";
export type { GiftScoutInput, GiftScoutRunOptions, GiftScoutRunResult } from "./types";
