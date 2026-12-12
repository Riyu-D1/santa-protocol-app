export type TrustKeyword = "stop" | "start" | "help" | "delete_me";

const stopKeywords = new Set(["stop", "stopall", "unsubscribe", "end", "quit"]);
const startKeywords = new Set(["start", "unstop", "resubscribe", "subscribe"]);

function normalise(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!,]+$/g, "");
}

/**
 * Classifies carrier-grade and privacy keywords. Matches whole-message commands
 * only (plus trailing punctuation) so host commands like "cancel game" or prose
 * containing the word "stop" are never swallowed.
 *
 * Note: bare CANCEL is deliberately NOT an opt-out keyword here: the final
 * public-launch spec reserves host-only "CANCEL" + "YES" as a game command
 * owned by the conversation engine. Global opt-out keywords are STOP,
 * STOPALL, UNSUBSCRIBE, END, QUIT.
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
