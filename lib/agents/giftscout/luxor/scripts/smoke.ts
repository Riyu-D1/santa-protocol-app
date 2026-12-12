import { findRealListings } from "../index";

const ideas = [
  {
    title: "Wool walking socks",
    why: "A warm pair, inside a modest budget.",
    est_price_minor: 1500,
    currency: "gbp",
    url: null,
    source: "llm" as const,
    is_mock: false
  }
];

const results = await findRealListings(ideas, 3000, "gbp");
for (const idea of results) {
  console.info(
    JSON.stringify({
      title: idea.title,
      url: idea.url,
      est_price_minor: idea.est_price_minor,
      source: idea.source,
      is_mock: idea.is_mock
    })
  );
}
