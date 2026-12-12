/**
 * Currency inference from the host handle's country calling code.
 * BUDGET with an explicit symbol/code always overrides this default.
 */
const CURRENCY_BY_CALLING_CODE: ReadonlyArray<readonly [string, string]> = [
  ["+44", "gbp"],
  ["+353", "eur"],
  ["+61", "aud"],
  ["+64", "nzd"],
  ["+91", "inr"],
  ["+27", "zar"],
  ["+65", "sgd"],
  ["+1", "usd"]
];

export const DEFAULT_CURRENCY = "usd";

export function currencyForHandle(handle: string): string {
  const digits = handle.replace(/[^\d+]/g, "");
  const withPlus = digits.startsWith("+") ? digits : `+${digits}`;
  for (const [prefix, currency] of CURRENCY_BY_CALLING_CODE) {
    if (withPlus.startsWith(prefix)) return currency;
  }
  return DEFAULT_CURRENCY;
}

/** Parse "BUDGET 20", "BUDGET £25", "BUDGET $30.50" into minor units. */
export function parseBudgetMinor(input: string): { amountMinor: number; currencyOverride?: string } | null {
  const match = /^\s*(£|\$|€)?\s*(\d+(?:\.\d{1,2})?)\s*(gbp|usd|eur|aud|nzd|inr|zar|sgd)?\s*$/i.exec(input);
  if (!match) return null;
  const amountMinor = Math.round(Number(match[2]) * 100);
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) return null;
  const symbolCurrency = match[1] === "£" ? "gbp" : match[1] === "$" ? "usd" : match[1] === "€" ? "eur" : undefined;
  const currencyOverride = (match[3]?.toLowerCase() ?? symbolCurrency) as string | undefined;
  return { amountMinor, ...(currencyOverride ? { currencyOverride } : {}) };
}
