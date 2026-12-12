import { formatMinor } from "./amounts";

/** Sent instead of any pay request while DEMO_MODE is on (or the game is a demo). */
export const TEST_MODE_PAYMENT_TEXT = "🧪 TEST MODE: no real money. Payment marked as received.";

export function potRequestText(amountMinor: number, currency: string, demo: boolean): string {
  const share = formatMinor(amountMinor, currency);
  if (demo) {
    return `MOCK: your share is ${share}, and no money moves, my dear. Text STOP to leave.`;
  }
  return `Ho ho ho, your share is ${share}. Tap the card to pay, or text STOP to leave.`;
}

export function potReminderText(demo: boolean): string {
  if (demo) return "MOCK: your share is still unpaid and no money moves, my dear. Text STOP to leave.";
  return "A gentle reminder: your share is still unpaid, my dear. Text STOP to leave.";
}

export function sentenceCount(text: string): number {
  const withoutDecimals = text.replace(/\d+\.\d+/g, (match) => match.replace(".", ""));
  return withoutDecimals
    .split(/[.!?]+/)
    .map((part) => part.trim())
    .filter(Boolean).length;
}

export function messageWithinTone(text: string): boolean {
  if (text.length > 160 || text.length === 0) return false;
  if (text.includes("**") || text.includes("`") || text.includes("#")) return false;
  const emoji = text.match(/\p{Extended_Pictographic}/gu) ?? [];
  if (emoji.length > 1) return false;
  const sentences = sentenceCount(text);
  return sentences >= 1 && sentences <= 2;
}
