const ALLOWED_EMOJI = ["🎅", "🎁", "🤫", "✅", "🎄"];
const EMOJI_PATTERN = /\p{Extended_Pictographic}\uFE0F?/gu;
const SENTENCE_SPLIT = /(?<=[.!?])\s+/;

const BRITISH_SPELLING: Array<[RegExp, string]> = [
  [/\bcolors\b/gi, "colours"],
  [/\bcolor\b/gi, "colour"],
  [/\bfavorites\b/gi, "favourites"],
  [/\bfavorite\b/gi, "favourite"],
  [/\bgrays\b/gi, "greys"],
  [/\bgray\b/gi, "grey"],
  [/\bjewelry\b/gi, "jewellery"],
  [/\btheaters\b/gi, "theatres"],
  [/\btheater\b/gi, "theatre"],
  [/\bcenters\b/gi, "centres"],
  [/\bcenter\b/gi, "centre"]
];

const LEAK_PATTERN =
  /\b(your santa is|i(?:'m| am) your santa|your giver|your receiver|has you|buying for)\b/i;

const SAFE_FALLBACK = "Let's stick to what you'd like for Christmas. Text STOP any time.";

export function splitSentences(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  return trimmed
    .split(SENTENCE_SPLIT)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

export function maskPhone(value: string): string {
  return value.replace(/\+\d{7,15}/g, (match) => `${match.slice(0, 4)}…${match.slice(-2)}`);
}

export function countEmoji(text: string): number {
  return [...text.matchAll(EMOJI_PATTERN)].length;
}

function applyBritishSpelling(text: string): string {
  let next = text;
  for (const [pattern, replacement] of BRITISH_SPELLING) {
    next = next.replace(pattern, (match) =>
      match[0] === match[0].toUpperCase() ? replacement[0].toUpperCase() + replacement.slice(1) : replacement
    );
  }
  return next;
}

function stripMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(^|\s)[*_]([^\s*_][^_*]*?)[*_](?=\s|$)/g, "$1$2")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/https?:\/\/\S+/gi, "");
}

function capEmoji(text: string): string {
  let kept = false;
  return text.replace(EMOJI_PATTERN, (match) => {
    const bare = match.replace("\uFE0F", "");
    const allowed = ALLOWED_EMOJI.includes(match) || ALLOWED_EMOJI.includes(bare);
    if (!allowed || kept) return "";
    kept = true;
    return match;
  });
}

function capLength(text: string): string {
  if (text.length <= 160) return text;
  const sliced = text.slice(0, 160);
  const wordBoundary = sliced.lastIndexOf(" ");
  return (wordBoundary > 40 ? sliced.slice(0, wordBoundary) : sliced).trim();
}

export function enforceMessageRules(text: string): string {
  const plain = applyBritishSpelling(stripMarkdown(text.replace(/\s+/g, " "))).trim();
  const sentences = splitSentences(plain).slice(0, 2).join(" ");
  const cleaned = capLength(maskPhone(capEmoji(sentences)).replace(/\s+/g, " ").trim());
  return cleaned || SAFE_FALLBACK;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function mentionsForbiddenName(text: string, name: string): boolean {
  const parts = name
    .split(/\s+/)
    .map((part) => part.replace(/[^\p{L}\p{N}]+/gu, ""))
    .filter((part) => part.length >= 3);
  return parts.some((part) => new RegExp(`\\b${escapeRegExp(part)}\\b`, "i").test(text));
}

export function guardOutbound(text: string, forbiddenNames: string[]): string {
  if (LEAK_PATTERN.test(text)) return SAFE_FALLBACK;
  if (forbiddenNames.some((name) => mentionsForbiddenName(text, name))) return SAFE_FALLBACK;
  return text;
}

export function finishBubble(text: string, forbiddenNames: string[] = []): string {
  return enforceMessageRules(guardOutbound(text, forbiddenNames));
}
