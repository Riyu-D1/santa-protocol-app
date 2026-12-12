const ALLOWED_EMOJI = ["🎅", "🎁", "🤫", "✅", "🎄"] as const;

const EMOJI_PATTERN = /\p{Extended_Pictographic}/gu;

export function formatPrice(minor: number, currency: string): string {
  const amount = (Math.max(0, Math.trunc(minor)) / 100).toFixed(2);
  const code = currency.toLowerCase();
  if (code === "gbp") return `£${amount}`;
  if (code === "usd") return `$${amount}`;
  return `${amount} ${currency.toUpperCase()}`;
}

export function stripMarkdown(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*_~`#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function shorten(value: string): string {
  const clean = stripMarkdown(value).replace(/\s+/g, " ").trim();
  if (clean.length <= 60) return clean;
  return `${clean.slice(0, 59).trimEnd()}…`;
}

function capEmoji(text: string): string {
  let kept = false;
  return text.replace(EMOJI_PATTERN, (token) => {
    const allowed = ALLOWED_EMOJI.includes(token as (typeof ALLOWED_EMOJI)[number]);
    if (!allowed || kept) return "";
    kept = true;
    return token;
  });
}

function capSentences(text: string): string {
  let seen = 0;
  let out = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? "";
    const prev = text[index - 1] ?? "";
    const next = text[index + 1] ?? "";
    const decimal = char === "." && /\d/.test(prev) && /\d/.test(next);
    const listMarker = char === "." && /\d/.test(prev) && (next === " " || next === "\n" || next === "");
    if (!decimal && !listMarker && (char === "." || char === "!" || char === "?")) {
      seen += 1;
      if (seen > 2) continue;
    }
    out += char;
  }
  return out;
}

export function sentenceCount(text: string): number {
  const withoutDecimals = text.replace(/(\d)\.(\d)/g, "$1$2");
  const withoutMarkers = withoutDecimals.replace(/(^|\n)(\d+)\.\s/g, "$1$2 ");
  return withoutMarkers.match(/[.!?]+/g)?.length ?? 0;
}

export function stripMarkdownKeepLines(value: string): string {
  return value
    .split("\n")
    .map((line) => stripMarkdown(line))
    .filter((line) => line.length > 0)
    .join("\n")
    .trim();
}

function pricesInMinor(text: string): number[] {
  const found: number[] = [];
  for (const match of text.matchAll(/(?:£|\$)\s?(\d+)\.(\d{2})/g)) {
    found.push(Number(match[1]) * 100 + Number(match[2]));
  }
  return found;
}

export function enforceGiftMessage(
  text: string,
  ideas: Array<{ title: string; est_price_minor: number; currency: string }>
): string {
  const fallback = formatGiftIdeasMessage(ideas);
  const cleaned = capEmoji(capSentences(stripMarkdownKeepLines(text)));
  const hasList = /(^|\n)\d+\.\s+\S/.test(cleaned);
  const cap = Math.max(0, ...ideas.map((idea) => idea.est_price_minor));
  const overBudget = pricesInMinor(cleaned).some((price) => price > cap);
  if (!hasList || overBudget || sentenceCount(cleaned) > 2 || /https?:\/\//.test(cleaned)) return fallback;
  return cleaned;
}

export function formatGiftIdeasMessage(
  ideas: Array<{ title: string; est_price_minor: number; currency: string }>
): string {
  const lines = ideas.slice(0, 3).map((idea, index) => {
    const title = shorten(idea.title);
    return `${index + 1}. ${title}, ${formatPrice(idea.est_price_minor, idea.currency)}`;
  });
  const intros = [
    "Nothing fitted the budget, I'm afraid. Text STOP if you want to leave.",
    "One idea under the budget, and a jolly good one. Text STOP if you want to leave.",
    "Two ideas under the budget, and jolly good ones. Text STOP if you want to leave.",
    "Three ideas under the budget, and jolly good ones. Text STOP if you want to leave."
  ];
  const intro = intros[lines.length] ?? intros[3];
  return capEmoji(capSentences([intro, ...lines].filter((line) => line.length > 0).join("\n"))).trim();
}
