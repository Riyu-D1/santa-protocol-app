import type { GiftScoutInput, GiftScoutListing } from "./types";

export interface MockCatalogItem {
  id: string;
  title: string;
  price: number;
  merchant: string;
  url: string;
  tags: string[];
  clutter: "low" | "high";
  blurb: string;
}

export const MOCK_GIFT_CATALOG: MockCatalogItem[] = [
  {
    id: "trail-cutlery",
    title: "Compact titanium trail cutlery set",
    price: 14.99,
    merchant: "MOCK Trail Supply",
    url: "https://example.com/mock-gifts/trail-cutlery",
    tags: ["hiking", "camping", "outdoors", "portable", "cooking"],
    clutter: "low",
    blurb: "packs away small for walks and camps"
  },
  {
    id: "insulated-bottle",
    title: "Insulated one-litre hiking bottle",
    price: 16.5,
    merchant: "MOCK Trail Supply",
    url: "https://example.com/mock-gifts/insulated-bottle",
    tags: ["hiking", "outdoors", "water", "travel", "fitness"],
    clutter: "low",
    blurb: "useful on every walk and easy to pack"
  },
  {
    id: "reading-lamp",
    title: "Rechargeable clip-on reading lamp",
    price: 12.99,
    merchant: "MOCK Home Library",
    url: "https://example.com/mock-gifts/reading-lamp",
    tags: ["reading", "books", "light", "travel", "quiet"],
    clutter: "low",
    blurb: "small, rechargeable and made for bedtime reading"
  },
  {
    id: "annotated-novel",
    title: "Beautifully annotated classic novel",
    price: 10.99,
    merchant: "MOCK Home Library",
    url: "https://example.com/mock-gifts/annotated-novel",
    tags: ["reading", "books", "literature", "quiet"],
    clutter: "low",
    blurb: "a proper object for a reader without adding ornaments"
  },
  {
    id: "coffee-aeropress",
    title: "Travel coffee press kit",
    price: 19.95,
    merchant: "MOCK Brew Corner",
    url: "https://example.com/mock-gifts/travel-coffee-press",
    tags: ["coffee", "travel", "camping", "cooking", "portable"],
    clutter: "low",
    blurb: "makes good coffee without a bulky machine"
  },
  {
    id: "tea-tasting",
    title: "Loose-leaf tea tasting flight",
    price: 13.75,
    merchant: "MOCK Brew Corner",
    url: "https://example.com/mock-gifts/tea-tasting",
    tags: ["tea", "cosy", "food", "quiet", "tasting"],
    clutter: "low",
    blurb: "consumable, varied and easy to store"
  },
  {
    id: "ornamental-figurine",
    title: "Ornamental woodland figurine",
    price: 15.25,
    merchant: "MOCK Gift House",
    url: "https://example.com/mock-gifts/woodland-figurine",
    tags: ["decoration", "ornament", "clutter", "home"],
    clutter: "high",
    blurb: "decorative but likely to sit on a shelf"
  },
  {
    id: "novelty-mug",
    title: "Oversized novelty slogan mug",
    price: 9.99,
    merchant: "MOCK Gift House",
    url: "https://example.com/mock-gifts/novelty-mug",
    tags: ["mug", "novelty", "clutter", "coffee", "tea"],
    clutter: "high",
    blurb: "fun once, then bulky cupboard filler"
  },
  {
    id: "sketchbook",
    title: "Pocket sketchbook and pencil wrap",
    price: 11.5,
    merchant: "MOCK Studio Supplies",
    url: "https://example.com/mock-gifts/pocket-sketchbook",
    tags: ["art", "drawing", "sketching", "creative", "portable"],
    clutter: "low",
    blurb: "compact enough to carry and actually use"
  },
  {
    id: "bike-repair",
    title: "Pocket bicycle repair kit",
    price: 18.25,
    merchant: "MOCK Trail Supply",
    url: "https://example.com/mock-gifts/bike-repair-kit",
    tags: ["cycling", "bike", "outdoors", "repair", "portable"],
    clutter: "low",
    blurb: "small, practical and made for the ride"
  },
  {
    id: "puzzle",
    title: "Two-player pocket puzzle game",
    price: 8.99,
    merchant: "MOCK Games Table",
    url: "https://example.com/mock-gifts/pocket-puzzle-game",
    tags: ["games", "puzzle", "travel", "quiet", "portable"],
    clutter: "low",
    blurb: "small enough for a coat pocket"
  },
  {
    id: "plant-pot",
    title: "Large decorative plant pot",
    price: 19.5,
    merchant: "MOCK Gift House",
    url: "https://example.com/mock-gifts/decorative-plant-pot",
    tags: ["plant", "home", "decoration", "clutter"],
    clutter: "high",
    blurb: "handsome, but it takes up permanent space"
  }
];

const STOP_WORDS = new Set([
  "about",
  "and",
  "are",
  "but",
  "for",
  "from",
  "gift",
  "gifts",
  "has",
  "hate",
  "hates",
  "into",
  "like",
  "likes",
  "love",
  "loves",
  "really",
  "the",
  "they",
  "them",
  "their",
  "with",
  "would"
]);

export function extractWishTokens(wish: string): { positiveTokens: string[]; negativeTokens: string[] } {
  const lower = wish.toLowerCase();
  const negativeMatch = lower.match(/(?:hates|hate|dislikes|dislike|avoids|avoid)\s+([a-z0-9 ,-]+?)(?:[.;]|$)/);
  const negativeText = negativeMatch?.[1] ?? "";
  const positiveText = negativeMatch ? lower.replace(negativeMatch[0], " ") : lower;
  const tokenise = (text: string) => {
    const words = text.match(/[a-z][a-z0-9-]{2,}/g) ?? [];
    return [...new Set(words.filter((word) => !STOP_WORDS.has(word)))].slice(0, 12);
  };
  return { positiveTokens: tokenise(positiveText), negativeTokens: tokenise(negativeText) };
}

function stableHash(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function itemText(item: MockCatalogItem): string {
  return `${item.title} ${item.tags.join(" ")}`.toLowerCase();
}

function scoreItem(item: MockCatalogItem, input: GiftScoutInput): { score: number; matched: string[]; avoided: string[] } {
  const { positiveTokens, negativeTokens } = extractWishTokens(input.wish);
  const text = itemText(item);
  let score = stableHash(`${input.wish}|${item.id}`) % 7;
  const matched: string[] = [];
  const avoided: string[] = [];

  for (const token of positiveTokens) {
    if (item.tags.includes(token)) {
      score += 24;
      matched.push(token);
    } else if (text.includes(token)) {
      score += 12;
      matched.push(token);
    }
  }

  for (const token of negativeTokens) {
    if (text.includes(token)) {
      score -= 32;
      avoided.push(token);
    }
  }

  if (negativeTokens.includes("clutter")) {
    score += item.clutter === "low" ? 9 : -28;
  }

  return { score, matched: [...new Set(matched)], avoided: [...new Set(avoided)] };
}

function reasonFor(item: MockCatalogItem, input: GiftScoutInput, matched: string[]): string {
  const fit = matched.length > 0 ? `Matches ${matched.slice(0, 3).join(", ")}` : "A deterministic fixture match";
  const clutterNote = extractWishTokens(input.wish).negativeTokens.includes("clutter")
    ? item.clutter === "low"
      ? "; compact rather than cluttery"
      : "; deprioritised because it is cluttery"
    : "";
  return `${fit}; ${item.blurb}${clutterNote}.`;
}

export function selectMockListings(input: GiftScoutInput): GiftScoutListing[] {
  return MOCK_GIFT_CATALOG.filter((item) => item.price <= input.budget)
    .map((item) => {
      const scored = scoreItem(item, input);
      return {
        item,
        score: scored.score,
        listing: {
          title: item.title,
          price: item.price,
          currency: input.currency,
          merchant: item.merchant,
          url: item.url,
          reason: reasonFor(item, input, scored.matched),
          matchScore: scored.score,
          source: "mock-fixture"
        } satisfies GiftScoutListing
      };
    })
    .sort((left, right) => right.score - left.score || left.item.price - right.item.price || left.item.id.localeCompare(right.item.id))
    .slice(0, 3)
    .map(({ listing }) => listing);
}
