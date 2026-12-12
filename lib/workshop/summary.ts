export const workshopKinds = [
  "join",
  "group_created",
  "player_added",
  "wishlist",
  "search",
  "draw",
  "budget",
  "payment"
] as const;

export type WorkshopKind = (typeof workshopKinds)[number];

const phonePattern = /(?:\+\d|\b\d{8,}\b)/;
const pairingPattern = /\bgives to\b|\bdrawn for\b|\bpaired with\b/i;
const urlPattern = /https?:\/\//i;
const quotedPattern = /["“][^"”]{12,}["”]/;
const identifierPattern = /[0-9a-f]{8}-[0-9a-f]{4}-/i;
const wishDetailPattern = /\b(wants|likes|wishes for)\b/i;

export function isWorkshopKind(value: string): value is WorkshopKind {
  return (workshopKinds as readonly string[]).includes(value);
}

export function isPublicWorkshopSummary(summary: string): boolean {
  const text = summary.trim();
  if (text.length < 3 || text.length > 180) return false;
  if (phonePattern.test(text)) return false;
  if (pairingPattern.test(text)) return false;
  if (urlPattern.test(text)) return false;
  if (quotedPattern.test(text)) return false;
  if (identifierPattern.test(text)) return false;
  if (wishDetailPattern.test(text)) return false;
  return true;
}

export function workshopSummary(kind: WorkshopKind, count: number | null): string {
  const total = count ?? 0;
  switch (kind) {
    case "join":
      return total === 1
        ? "A player joined. 1 in the workshop."
        : `A player joined. ${total} in the workshop.`;
    case "group_created":
      return "Santa opened the group chat.";
    case "player_added":
      return total > 0
        ? `Santa added a player to the chat. ${total} in the group.`
        : "Santa added a player to the chat.";
    case "wishlist":
      return total === 1
        ? "Interviewer collected 1 wishlist. Contents stay private."
        : `Interviewer collected ${total} wishlists. Contents stay private.`;
    case "search":
      return total === 1 ? "Gift Scout found 1 candidate." : `Gift Scout found ${total} candidates.`;
    case "draw":
      return total > 0
        ? `Matchmaker shuffled ${total} pairs. Names stay hidden.`
        : "Matchmaker shuffled the pairs. Names stay hidden.";
    case "budget":
      return "Treasurer confirmed the budget.";
    case "payment":
      return total === 1 ? "Treasurer confirmed 1 payment." : `Treasurer confirmed ${total} payments.`;
    default:
      return "The workshop moved on.";
  }
}
