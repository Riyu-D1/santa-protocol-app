export type TrustKeyword = "stop" | "start" | "help" | "delete_me";

const stopKeywords = new Set(["stop", "stopall", "unsubscribe", "cancel", "end", "quit"]);
const startKeywords = new Set(["start", "unstop", "resubscribe", "subscribe"]);

function normalise(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!,]+$/g, "");
}

/**
 * Classifies carrier-grade and privacy keywords. Matches whole-message commands
 * only (plus trailing punctuation) so host commands like "cancel game" or prose
 * containing the word "stop" are never swallowed.
 *
 * Note: CANCEL is reserved as an opt-out keyword per US carrier rules, so the
 * host game-cancellation command must be something else (e.g. "CANCEL GAME").
 */
export function classifyTrustKeyword(text: string): TrustKeyword | null {
  const normalised = normalise(text);
  if (!normalised) return null;
  if (stopKeywords.has(normalised)) return "stop";
  if (startKeywords.has(normalised)) return "start";
  if (normalised === "help") return "help";
  if (normalised === "delete me" || normalised === "delete my data" || normalised === "deleteme") return "delete_me";
  return null;
}

export function isOptOutKeyword(text: string): boolean {
  return classifyTrustKeyword(text) === "stop";
}

/** Final-spec name for the same classifier (the engine intercepts these before routing). */
export const classifyPrivacyKeyword = classifyTrustKeyword;
export type PrivacyKeyword = TrustKeyword;
