/** Deterministic wishlist helpers used by the public conversation engine. */

export function normaliseWishText(text: string, maxLength = 300): string {
  return text
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function appendWishItem(existing: readonly string[], item: string): string[] {
  const normalised = normaliseWishText(item);
  if (!normalised) return [...existing];
  if (existing.some((entry) => entry.toLowerCase() === normalised.toLowerCase())) return [...existing];
  return [...existing, normalised];
}
