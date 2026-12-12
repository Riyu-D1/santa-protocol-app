export type Topic = "likes" | "dislikes" | "sizes" | "nogos";

export interface WishFacts {
  likes: string[];
  dislikes: string[];
  sizes: string[];
  colours: string[];
  noGos: string[];
  answered: Topic[];
}

const COLOURS = [
  "navy",
  "black",
  "white",
  "red",
  "blue",
  "green",
  "grey",
  "gray",
  "brown",
  "pink",
  "purple",
  "orange",
  "yellow",
  "beige",
  "cream",
  "burgundy",
  "olive",
  "teal",
  "gold",
  "silver",
  "maroon",
  "khaki"
];

const SIZE_RELEVANT =
  /\b(jumper|jumpers|sweater|sweaters|shirt|shirts|tee|t-shirt|hoodie|dress|dresses|coat|jacket|jeans|trousers|socks|sock|shoes|trainers|boots|gloves|scarf|scarves|hat|hats|ring|necklace|bracelet|pyjamas|pajamas|slippers|knit|knitted|wool|clothing|clothes|size|sizes)\b/i;

const EMPTY_ANSWER =
  /^(?:no|nope|nah|none|nothing|n\/a|na|not really|nothing really|no thanks|all good|no idea|skip|that's all|thats all)$/i;

const CUES: Array<{ pattern: RegExp; topic: Topic }> = [
  { pattern: /^(?:likes?)\s*[:\-]\s*(.+)$/i, topic: "likes" },
  { pattern: /^(?:dislikes?)\s*[:\-]\s*(.+)$/i, topic: "dislikes" },
  { pattern: /^(?:no[- ]?gos?|hard nos?)\s*[:\-]?\s*(.+)$/i, topic: "nogos" },
  { pattern: /^(?:avoid|never)\s*[:\-]?\s*(.+)$/i, topic: "nogos" },
  { pattern: /^(?:please\s+)?no\s+(.+)$/i, topic: "nogos" },
  { pattern: /^(?:i\s+)?(?:really\s+)?(?:dislike|hate|detest)\s+(.+)$/i, topic: "dislikes" },
  { pattern: /^(?:i\s+)?(?:do not|don't|dont)\s+(?:really\s+)?(?:like|want|enjoy)\s+(.+)$/i, topic: "dislikes" },
  { pattern: /^(?:i(?:'d| would)\s+(?:really\s+)?(?:like|love))\s+(.+)$/i, topic: "likes" },
  { pattern: /^(?:i\s+)?(?:really\s+)?(?:like|love|adore|enjoy|want|fancy)\s+(.+)$/i, topic: "likes" },
  { pattern: /^(?:sizes?|shoe size)\s*[:\-]?\s*(.+)$/i, topic: "sizes" },
  { pattern: /^(?:colours?|colors?)\s*[:\-]\s*(.+)$/i, topic: "sizes" }
];

export function emptyFacts(): WishFacts {
  return { likes: [], dislikes: [], sizes: [], colours: [], noGos: [], answered: [] };
}

export function sizesRelevant(facts: Pick<WishFacts, "likes" | "dislikes" | "sizes" | "colours">): boolean {
  if (facts.sizes.length > 0 || facts.colours.length > 0) return true;
  return SIZE_RELEVANT.test([...facts.likes, ...facts.dislikes].join(" "));
}

export function nextTopic(facts: WishFacts): Topic | null {
  const order: Topic[] = ["likes", "dislikes", "sizes", "nogos"];
  for (const topic of order) {
    if (topic === "sizes" && !sizesRelevant(facts)) continue;
    if (!facts.answered.includes(topic)) return topic;
  }
  return null;
}

export function isInterviewComplete(facts: WishFacts): boolean {
  return nextTopic(facts) === null;
}

function clausesOf(text: string): string[] {
  return text
    .replace(/([.!?])\s+/g, "$1\n")
    .split(/[\n;]+/)
    .map((clause) => clause.replace(/[.!?]+$/g, "").trim())
    .filter(Boolean);
}

function cleanItem(value: string): string {
  return value
    .replace(/[.!?]+$/g, "")
    .replace(/^(?:a|an|the|some|my)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function splitList(value: string): string[] {
  return value
    .split(/\s*,\s*|\s+&\s+|\s+and\s+/i)
    .map(cleanItem)
    .filter((item) => item.length > 1 || normaliseSize(item) !== null);
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

function normaliseColour(word: string): string {
  const lower = word.toLowerCase();
  return lower === "gray" ? "grey" : lower;
}

function normaliseSize(token: string): string | null {
  const trimmed = token.trim().toLowerCase().replace(/\s+/g, " ");
  const letter = /^(xxs|xs|s|m|l|xl|xxl|xxxl)$/i.exec(trimmed);
  if (letter) return letter[1].toUpperCase();
  if (/^(small|medium|large)$/i.test(trimmed)) return trimmed;
  if (/^\d{1,2}$/.test(trimmed)) return trimmed;
  const regional = /^(uk|eu|us)\s*(\d{1,2})$/i.exec(trimmed);
  if (regional) return `${regional[1].toUpperCase()} ${regional[2]}`;
  return null;
}

function addAnswered(facts: WishFacts, topic: Topic): void {
  if (!facts.answered.includes(topic)) facts.answered.push(topic);
}

function addItems(facts: WishFacts, topic: Topic, items: string[]): void {
  if (topic === "likes") facts.likes.push(...items);
  if (topic === "dislikes") facts.dislikes.push(...items);
  if (topic === "nogos") facts.noGos.push(...items);
  if (topic === "sizes") {
    for (const item of items) {
      const labelledColour = /^(?:colours?|colors?)\s+(.+)$/i.exec(item);
      if (labelledColour) {
        const colour = normaliseColour(labelledColour[1]);
        if (COLOURS.includes(colour) || COLOURS.includes(labelledColour[1].toLowerCase())) {
          facts.colours.push(normaliseColour(colour));
        }
        continue;
      }
      const size = normaliseSize(item);
      if (size) facts.sizes.push(size);
    }
  }
  if (items.length > 0 || topic === "sizes") addAnswered(facts, topic);
}

function harvestAttributes(text: string, facts: WishFacts, pending: Topic | null): void {
  const loose = pending === "sizes" || SIZE_RELEVANT.test(text) || /\b(size|sizes|colour|color)\b/i.test(text);
  if (loose || /\b(colour|color)\b/i.test(text)) {
    for (const colour of COLOURS) {
      if (new RegExp(`\\b${colour}\\b`, "i").test(text)) facts.colours.push(normaliseColour(colour));
    }
  }

  const explicit = /\bsize\s*(?:is\s*)?(xxs|xs|s|m|l|xl|xxl|xxxl|\d{1,2})\b/gi;
  for (const match of text.matchAll(explicit)) {
    const size = normaliseSize(match[1] ?? "");
    if (size) facts.sizes.push(size);
  }

  const phrase = /\b(?:i(?:'m| am)\s+(?:a\s+)?|(?:like\s+)?(?:a|an)\s+)(xxs|xs|small|medium|large|xl|xxl)\b/gi;
  for (const match of text.matchAll(phrase)) {
    const size = normaliseSize(match[1] ?? "");
    if (size) facts.sizes.push(size);
  }

  const regional = /\b(uk|eu|us)\s*(\d{1,2})\b/gi;
  for (const match of text.matchAll(regional)) {
    facts.sizes.push(`${(match[1] ?? "").toUpperCase()} ${match[2] ?? ""}`.trim());
  }

  if (pending === "sizes") {
    for (const token of text.split(/[^a-z0-9]+/i)) {
      const size = normaliseSize(token);
      if (size) facts.sizes.push(size);
    }
  }
}

export function extractWishFacts(text: string, pending: Topic | null): WishFacts {
  const facts = emptyFacts();
  const trimmed = text.trim();
  if (!trimmed) return facts;

  if (EMPTY_ANSWER.test(trimmed.replace(/\s+/g, " "))) {
    if (pending) addAnswered(facts, pending);
    return facts;
  }

  let consumed = false;
  for (const clause of clausesOf(trimmed)) {
    const cue = CUES.find((candidate) => candidate.pattern.test(clause));
    if (!cue) continue;
    const body = cue.pattern.exec(clause)?.[1] ?? "";
    addItems(facts, cue.topic, splitList(body));
    consumed = true;
  }

  harvestAttributes(trimmed, facts, pending);
  if (facts.sizes.length > 0) addAnswered(facts, "sizes");

  if (!consumed && pending) {
    if (pending === "sizes") addAnswered(facts, "sizes");
    else addItems(facts, pending, splitList(trimmed));
  }

  facts.likes = unique(facts.likes);
  facts.dislikes = unique(facts.dislikes);
  facts.sizes = unique(facts.sizes);
  facts.colours = unique(facts.colours);
  facts.noGos = unique(facts.noGos);
  return facts;
}

export function mergeFacts(current: WishFacts, incoming: WishFacts): WishFacts {
  const merged = emptyFacts();
  merged.likes = unique([...current.likes, ...incoming.likes]);
  merged.dislikes = unique([...current.dislikes, ...incoming.dislikes]);
  merged.sizes = unique([...current.sizes, ...incoming.sizes]);
  merged.colours = unique([...current.colours, ...incoming.colours]);
  merged.noGos = unique([...current.noGos, ...incoming.noGos]);
  merged.answered = unique([...current.answered, ...incoming.answered]) as Topic[];
  return merged;
}
