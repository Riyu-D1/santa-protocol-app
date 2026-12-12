import type { ScoutIdea } from "../types";

export const UK_SHOP_SEARCH = "https://www.johnlewis.com/search?search-term=";
const SHOP_HOST = "johnlewis.com";

export interface ShopListing {
  query: string;
  url: string;
  priceMinor: number;
  currency: string;
}

export interface SandboxSearchOutput {
  screenshotPath: string | null;
  opened: string[];
  listings: ShopListing[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function isShopListingUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (host === SHOP_HOST || host.endsWith(`.${SHOP_HOST}`));
  } catch {
    return false;
  }
}

function readListing(value: unknown): ShopListing | null {
  const record = asRecord(value);
  if (!record) return null;
  if (typeof record.query !== "string" || typeof record.url !== "string") return null;
  if (typeof record.priceMinor !== "number" || !Number.isInteger(record.priceMinor)) return null;
  if (typeof record.currency !== "string" || record.currency.trim().length !== 3) return null;
  if (!isShopListingUrl(record.url)) return null;
  return {
    query: record.query,
    url: record.url,
    priceMinor: record.priceMinor,
    currency: record.currency.toLowerCase()
  };
}

export function parseSandboxOutput(stdout: string): SandboxSearchOutput | null {
  const candidates = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("{"));
  candidates.push(stdout.trim());

  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    const line = candidates[index];
    if (!line) continue;
    try {
      const record = asRecord(JSON.parse(line) as unknown);
      if (!record || !Array.isArray(record.listings)) continue;
      const listings = record.listings.map(readListing).filter((item): item is ShopListing => item !== null);
      const opened = Array.isArray(record.opened)
        ? record.opened.filter((item): item is string => typeof item === "string")
        : [];
      const screenshotPath = typeof record.screenshotPath === "string" ? record.screenshotPath : null;
      return { screenshotPath, opened, listings };
    } catch {
      continue;
    }
  }
  return null;
}

function sameTitle(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

export function applyListings(
  ideas: ScoutIdea[],
  output: SandboxSearchOutput,
  budgetMinor: number,
  currency: string
): ScoutIdea[] {
  const wanted = currency.toLowerCase();
  return ideas.map((idea) => {
    const listing = output.listings.find((item) => sameTitle(item.query, idea.title));
    if (!listing) return idea;
    if (listing.currency !== wanted) return idea;
    if (listing.priceMinor < 0 || listing.priceMinor > budgetMinor) return idea;
    return {
      ...idea,
      url: listing.url,
      est_price_minor: listing.priceMinor,
      currency: wanted,
      source: "search"
    };
  });
}
