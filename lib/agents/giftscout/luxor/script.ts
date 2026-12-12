export const GIFT_SCOUT_SCRIPT_PATH = "/home/tenki/giftscout-search.cjs";
export const GIFT_SCOUT_INPUT_PATH = "/home/tenki/giftscout-input.json";
export const GIFT_SCOUT_OUTPUT_PATH = "/home/tenki/giftscout-results.json";

/*
 * Fixed guest script. It contains no user input. The wish, budget and currency
 * are read only from the JSON file at GIFT_SCOUT_INPUT_PATH.
 */
export const GIFT_SCOUT_SEARCH_SCRIPT = String.raw`"use strict";

const fs = require("node:fs");
const os = require("node:os");

const INPUT_PATH = "/home/tenki/giftscout-input.json";
const OUTPUT_PATH = "/home/tenki/giftscout-results.json";
const HTTP_TIMEOUT_MS = 4500;

const CURATED_CATALOG = [
  { id: "trail-cutlery", title: "Compact titanium trail cutlery set", priceUsd: 14.99, merchant: "Curated demo outdoor catalogue", url: "https://example.com/demo-gifts/trail-cutlery", tags: ["hiking", "camping", "outdoors", "portable", "cooking"], clutter: "low" },
  { id: "insulated-bottle", title: "Insulated one-litre hiking bottle", priceUsd: 16.5, merchant: "Curated demo outdoor catalogue", url: "https://example.com/demo-gifts/insulated-bottle", tags: ["hiking", "outdoors", "water", "travel", "fitness"], clutter: "low" },
  { id: "reading-lamp", title: "Rechargeable clip-on reading lamp", priceUsd: 12.99, merchant: "Curated demo home catalogue", url: "https://example.com/demo-gifts/reading-lamp", tags: ["reading", "books", "light", "travel", "quiet"], clutter: "low" },
  { id: "annotated-novel", title: "Beautifully annotated classic novel", priceUsd: 10.99, merchant: "Curated demo home catalogue", url: "https://example.com/demo-gifts/annotated-novel", tags: ["reading", "books", "literature", "quiet"], clutter: "low" },
  { id: "coffee-press", title: "Travel coffee press kit", priceUsd: 19.95, merchant: "Curated demo brew catalogue", url: "https://example.com/demo-gifts/travel-coffee-press", tags: ["coffee", "travel", "camping", "cooking", "portable"], clutter: "low" },
  { id: "tea-tasting", title: "Loose-leaf tea tasting flight", priceUsd: 13.75, merchant: "Curated demo brew catalogue", url: "https://example.com/demo-gifts/tea-tasting", tags: ["tea", "cosy", "food", "quiet", "tasting"], clutter: "low" },
  { id: "ornamental-figurine", title: "Ornamental woodland figurine", priceUsd: 15.25, merchant: "Curated demo gift catalogue", url: "https://example.com/demo-gifts/woodland-figurine", tags: ["decoration", "ornament", "clutter", "home"], clutter: "high" },
  { id: "novelty-mug", title: "Oversized novelty slogan mug", priceUsd: 9.99, merchant: "Curated demo gift catalogue", url: "https://example.com/demo-gifts/novelty-mug", tags: ["mug", "novelty", "clutter", "coffee", "tea"], clutter: "high" },
  { id: "sketchbook", title: "Pocket sketchbook and pencil wrap", priceUsd: 11.5, merchant: "Curated demo studio catalogue", url: "https://example.com/demo-gifts/pocket-sketchbook", tags: ["art", "drawing", "sketching", "creative", "portable"], clutter: "low" },
  { id: "bike-repair", title: "Pocket bicycle repair kit", priceUsd: 18.25, merchant: "Curated demo outdoor catalogue", url: "https://example.com/demo-gifts/bike-repair-kit", tags: ["cycling", "bike", "outdoors", "repair", "portable"], clutter: "low" },
  { id: "puzzle-game", title: "Two-player pocket puzzle game", priceUsd: 8.99, merchant: "Curated demo games catalogue", url: "https://example.com/demo-gifts/pocket-puzzle-game", tags: ["games", "puzzle", "travel", "quiet", "portable"], clutter: "low" },
  { id: "plant-pot", title: "Large decorative plant pot", priceUsd: 19.5, merchant: "Curated demo gift catalogue", url: "https://example.com/demo-gifts/decorative-plant-pot", tags: ["plant", "home", "decoration", "clutter"], clutter: "high" }
];

const STOP_WORDS = new Set([
  "about", "and", "are", "but", "for", "from", "gift", "gifts", "has", "hate", "hates",
  "into", "like", "likes", "love", "loves", "really", "the", "they", "them", "their", "with", "would"
]);

function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function validHttpsUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function hashText(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function tokenise(text) {
  const words = String(text).toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) || [];
  return Array.from(new Set(words.filter((word) => !STOP_WORDS.has(word)))).slice(0, 12);
}

function extractWishTokens(wish) {
  const lower = String(wish).toLowerCase();
  const negativeMatch = lower.match(/(?:hates|hate|dislikes|dislike|avoids|avoid)\s+([a-z0-9 ,-]+?)(?:[.;]|$)/);
  const negativeText = negativeMatch ? negativeMatch[1] : "";
  const positiveText = negativeMatch ? lower.replace(negativeMatch[0], " ") : lower;
  return { positiveTokens: tokenise(positiveText), negativeTokens: tokenise(negativeText) };
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { accept: "application/json", "user-agent": "santa-protocol-giftscout/1.0" }
    });
    if (!response.ok) throw new Error("HTTP " + response.status + " from product data endpoint");
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

function money(value) {
  return Math.round(value * 100) / 100;
}

function productText(candidate) {
  return (candidate.title + " " + candidate.tags.join(" ")).toLowerCase();
}

function scoreCandidate(candidate, positiveTokens, negativeTokens, fingerprint) {
  const text = productText(candidate);
  let score = hashText(fingerprint + "|" + candidate.id) % 7;
  const matched = [];

  for (const token of positiveTokens) {
    if (candidate.tags.includes(token)) {
      score += 24;
      matched.push(token);
    } else if (text.includes(token)) {
      score += 12;
      matched.push(token);
    }
  }

  for (const token of negativeTokens) {
    if (text.includes(token)) score -= 32;
  }

  if (negativeTokens.includes("clutter")) {
    score += candidate.clutter === "low" ? 9 : -28;
  }

  return { score, matched: Array.from(new Set(matched)) };
}

function reasonFor(candidate, matched, negativeTokens) {
  const lead = matched.length > 0 ? "Matches " + matched.slice(0, 3).join(", ") : "Best budget-compatible fallback";
  const clutter = negativeTokens.includes("clutter") && candidate.clutter === "low" ? "; compact rather than cluttery" : "";
  return lead + "; " + candidate.summary + clutter + ".";
}

function normaliseCandidate(raw, currency, rate) {
  const title = cleanText(raw.title, 120);
  const url = validHttpsUrl(raw.url);
  const priceUsd = Number(raw.priceUsd);
  if (!title || !url || !Number.isFinite(priceUsd) || priceUsd <= 0) return null;
  return {
    id: cleanText(String(raw.id || title), 80),
    title,
    price: money(priceUsd * rate),
    currency,
    merchant: cleanText(raw.merchant, 80) || "Unknown merchant",
    url,
    tags: Array.isArray(raw.tags) ? raw.tags.map((tag) => cleanText(String(tag), 30).toLowerCase()).filter(Boolean).slice(0, 8) : [],
    clutter: raw.clutter === "high" ? "high" : "low",
    summary: cleanText(raw.summary, 140) || "fits the brief without depending on novelty clutter",
    source: cleanText(raw.source, 80) || "catalogue"
  };
}

async function main() {
  const input = JSON.parse(fs.readFileSync(INPUT_PATH, "utf8"));
  const wish = cleanText(input.wish, 300);
  const budget = Number(input.budget);
  const currency = String(input.currency || "").toUpperCase();
  if (!wish) throw new Error("input JSON did not contain a wish");
  if (!Number.isFinite(budget) || budget < 1 || budget > 500) throw new Error("input JSON budget was outside 1-500");
  if (!["GBP", "USD", "EUR"].includes(currency)) throw new Error("input JSON currency was not GBP, USD or EUR");

  const extracted = extractWishTokens(wish);
  const positiveTokens = extracted.positiveTokens;
  const negativeTokens = extracted.negativeTokens;
  const networkErrors = [];
  let rate = 1;
  let rateSource = "no conversion needed";

  if (currency !== "USD") {
    const fallbackRates = { GBP: 0.79, EUR: 0.92 };
    rate = fallbackRates[currency];
    rateSource = "fixed demo conversion rate";
    try {
      const payload = await fetchJson("https://open.er-api.com/v6/latest/USD");
      const liveRate = payload && payload.rates ? Number(payload.rates[currency]) : NaN;
      if (Number.isFinite(liveRate) && liveRate > 0) {
        rate = liveRate;
        rateSource = "open.er-api.com USD conversion rate";
      }
    } catch (error) {
      networkErrors.push("currency conversion fallback: " + cleanText(error && error.message ? error.message : String(error), 100));
    }
  }

  const queries = (positiveTokens.length > 0 ? positiveTokens : ["gift"]).slice(0, 3);
  const remoteCandidates = [];
  await Promise.all(queries.map(async (query) => {
    try {
      const payload = await fetchJson("https://dummyjson.com/products/search?q=" + encodeURIComponent(query) + "&limit=8");
      const products = Array.isArray(payload && payload.products) ? payload.products : [];
      for (const product of products) {
        const candidate = normaliseCandidate({
          id: "dummyjson-" + String(product.id),
          title: product.title,
          priceUsd: product.price,
          merchant: "DummyJSON sample catalogue",
          url: "https://dummyjson.com/products/" + encodeURIComponent(String(product.id)),
          tags: [product.category, query].concat(Array.isArray(product.tags) ? product.tags : []),
          clutter: ["home-decoration", "furniture"].includes(String(product.category)) ? "high" : "low",
          summary: cleanText(product.description, 110) || "matched the search term in the sample catalogue",
          source: "dummyjson-live-fetch"
        }, currency, rate);
        if (candidate) remoteCandidates.push(candidate);
      }
    } catch (error) {
      networkErrors.push("product search fallback for " + query + ": " + cleanText(error && error.message ? error.message : String(error), 100));
    }
  }));

  const curatedCandidates = CURATED_CATALOG.map((item) => normaliseCandidate({
    id: item.id,
    title: item.title,
    priceUsd: item.priceUsd,
    merchant: item.merchant,
    url: item.url,
    tags: item.tags,
    clutter: item.clutter,
    summary: "a curated fallback item inside the fixed script",
    source: "curated-fallback-catalogue"
  }, currency, rate)).filter(Boolean);

  const byId = new Map();
  for (const candidate of remoteCandidates.concat(curatedCandidates)) {
    if (!byId.has(candidate.id)) byId.set(candidate.id, candidate);
  }

  const fingerprint = hashText(wish).toString(16) + ":" + currency + ":" + budget.toFixed(2);
  const ranked = Array.from(byId.values())
    .filter((candidate) => candidate.price <= budget)
    .map((candidate) => {
      const scored = scoreCandidate(candidate, positiveTokens, negativeTokens, fingerprint);
      return { candidate, score: scored.score, matched: scored.matched };
    })
    .sort((left, right) => right.score - left.score || left.candidate.price - right.candidate.price || left.candidate.id.localeCompare(right.candidate.id));

  const selected = ranked.slice(0, 3).map(({ candidate, score, matched }) => ({
    title: candidate.title,
    price: candidate.price,
    currency,
    merchant: candidate.merchant,
    url: candidate.url,
    reason: reasonFor(candidate, matched, negativeTokens),
    matchScore: score,
    source: candidate.source
  }));

  if (selected.length < 3) {
    throw new Error("only " + selected.length + " catalogue items were under the budget");
  }

  const output = {
    schemaVersion: 1,
    runtime: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      hostname: os.hostname()
    },
    search: {
      queries,
      positiveTokens,
      negativeTokens,
      remoteResultCount: remoteCandidates.length,
      dataSource: remoteCandidates.length > 0 ? "DummyJSON sample catalogue plus curated fallback catalogue" : "curated fallback catalogue",
      rateSource,
      networkErrors: networkErrors.slice(0, 3)
    },
    listings: selected
  };

  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2));
  console.log("giftscout search complete: " + selected.length + " listings");
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exitCode = 1;
});
`;
