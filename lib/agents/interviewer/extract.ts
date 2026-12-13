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
  /^(?:no|nope|nah|none|nothing|n\/a|na|not really|nothing really|no thanks|all good|no idea|that's all|thats all)$/i;

const NONCOMMITTAL_PHRASES = new Set([
  "idk",
  "i do not know",
  "i don't know",
  "i dont know",
  "i do not really know",
  "i don't really know",
  "i dont really know",
  "do not know",
  "don't know",
  "dont know",
  "dunno",
  "i dunno",
  "not sure",
  "not really sure",
  "i'm not sure",
  "im not sure",
  "i am not sure",
  "unsure",
  "i'm unsure",
  "im unsure",
  "not certain",
  "no clue",
  "no idea",
  "i have no clue",
  "i've no clue",
  "ive no clue",
  "i have no idea",
  "i've no idea",
  "ive no idea",
  "haven't a clue",
  "havent a clue",
  "whatever",
  "whatever you think",
  "whatever you like",
  "whatever you fancy",
  "whatever works",
  "whatever's fine",
  "whatevers fine",
  "whatever's good",
  "whatevers good",
  "anything",
  "anything really",
  "anything you think",
  "anything is fine",
  "anything's fine",
  "anythings fine",
  "anything works",
  "anything goes",
  "anything at all",
  "any",
  "any is fine",
  "surprise me",
  "up to you",
  "you pick",
  "no preference",
  "no preferences",
  "no particular preference",
  "no strong preference",
  "no opinion",
  "i have no preference",
  "i've no preference",
  "ive no preference",
  "i do not have a preference",
  "i don't have a preference",
  "i dont have a preference",
  "nothing in particular",
  "nothing particular",
  "nothing specific",
  "i do not mind",
  "i don't mind",
  "i dont mind",
  "i do not really mind",
  "i don't really mind",
  "i dont really mind",
  "do not mind",
  "don't mind",
  "dont mind",
  "do not really mind",
  "don't really mind",
  "dont really mind",
  "meh",
  "either way",
  "you choose",
  "you decide",
  "not bothered",
  "i'm not bothered",
  "im not bothered",
  "i am not bothered",
  "not fussed",
  "i'm not fussed",
  "im not fussed",
  "i am not fussed",
  "no strong feelings",
  "no strong feelings either way",
  "not bothered either way",
  "i'm easy",
  "im easy",
  "i am easy",
  "easy",
  "maybe",
  "perhaps",
  "possibly",
  "maybe not",
  "i guess",
  "i guess so",
  "i think",
  "i think so",
  "i suppose",
  "i suppose so",
  "kind of",
  "sort of",
  "kinda",
  "sorta"
]);

const UNCERTAIN_WITH_TRAILING =
  /^(?:idk|i\s+(?:do\s+not|don'?t|dont)(?:\s+really)?\s+know|(?:do\s+not|don'?t|dont)\s+know|i\s+dunno|dunno|i'?m\s+not\s+sure|i'?m\s+unsure|not\s+sure|unsure|no\s+clue|no\s+idea|i\s+have\s+no\s+idea|i'?ve\s+no\s+idea|haven'?t\s+a\s+clue)(?:\s+(?:what\s+(?:i\s+)?(?:want|need|like)|what\s+to\s+(?:get|receive|choose|say)|about\s+it|yet|really)\s*)+$/i;

const SKIP_PHRASES = new Set([
  "skip",
  "please skip",
  "skip please",
  "skip this",
  "skip that",
  "skip it",
  "skip this one",
  "skip this question",
  "skip for now",
  "skip this please",
  "skip this one please",
  "please skip this",
  "please skip this one",
  "can we skip",
  "can we skip this",
  "can we skip this one",
  "can you skip",
  "can you skip this",
  "can you skip this one",
  "could we skip",
  "could we skip this",
  "could we skip this one",
  "could you skip",
  "could you skip this",
  "could you skip this one",
  "let's skip",
  "lets skip",
  "let's skip this",
  "lets skip this",
  "let's skip this one",
  "lets skip this one",
  "pass",
  "pass please",
  "pass on this",
  "pass on this one",
  "pass on this question",
  "next",
  "next please",
  "next question",
  "next one",
  "move on",
  "move on please",
  "move along"
]);

const LEADING_INDIFFERENCE =
  /^(?:i\s+(?:do\s+not|don'?t|dont)(?:\s+really)?\s+know|i\s+dunno|dunno|i\s+have\s+no\s+idea|i'?ve\s+no\s+idea|i'?m\s+not\s+sure|i'?m\s+unsure|not\s+sure|unsure|idk|no\s+clue|no\s+idea)(?:\s+what\s+(?:i\s+)?(?:want|need|like)|\s+what\s+to\s+(?:get|receive|choose|say))?(?:\s*,\s*|\s+(?:but|though|yet)\s+|\s+)(?=maybe\b|perhaps\b|possibly\b|i\s+guess\b|i\s+think\b|i\s+suppose\b|kind\s+of\b|sort\s+of\b|kinda\b|sorta\b)/i;

const DISCOURSE_PREFIX =
  /^(?:(?:maybe|perhaps|possibly|i\s+guess|i\s+think|i\s+suppose|kind\s+of|sort\s+of|kinda|sorta|but|so|then)\s*,?\s+)+/i;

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

function canonical(value: string): string {
  return value
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[,;]+/g, " ")
    .replace(/[.!?]+$/g, "")
    .replace(/(?:\s+(?:please|thanks|thank you|tbh))+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isEmptyAnswer(value: string): boolean {
  return EMPTY_ANSWER.test(canonical(value));
}

function isNoncommittalAnswer(value: string): boolean {
  return NONCOMMITTAL_PHRASES.has(canonical(value)) || UNCERTAIN_WITH_TRAILING.test(canonical(value));
}

function isSkipAnswer(value: string): boolean {
  return SKIP_PHRASES.has(canonical(value));
}

function isNoPreferenceAnswer(value: string): boolean {
  return isEmptyAnswer(value) || isNoncommittalAnswer(value) || isSkipAnswer(value);
}

function stripLeadingDiscourse(value: string): string {
  let next = value.trim().replace(/^[,;]\s*/, "");
  for (;;) {
    const stripped = next.replace(DISCOURSE_PREFIX, "").trim();
    if (stripped === next) return next;
    next = stripped;
  }
}

function stripLeadingNoncommittalSegments(clause: string): { text: string; found: boolean } {
  let text = clause.trim();
  let found = false;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const comma = /^([^,;]+)[,;]\s*(.+)$/.exec(text);
    if (comma && isNoPreferenceAnswer(comma[1] ?? "")) {
      text = (comma[2] ?? "").trim();
      found = true;
      continue;
    }

    const leading = LEADING_INDIFFERENCE.exec(text);
    if (!leading) break;
    text = text.slice(leading[0].length).trim();
    found = true;
  }

  return { text: stripLeadingDiscourse(text), found };
}

function cleanItem(value: string): string {
  return value
    .replace(/[.!?]+$/g, "")
    .replace(/^(?:a|an|the|some|my)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function rawListParts(value: string): string[] {
  return value
    .split(/\s*,\s*|\s+&\s+|\s+and\s+/i)
    .map((part) => cleanItem(stripLeadingDiscourse(part)))
    .filter(Boolean);
}

function splitList(value: string): string[] {
  return rawListParts(value).filter(
    (item) => !isNoPreferenceAnswer(item) && (item.length > 1 || normaliseSize(item) !== null)
  );
}

function listIsOnlyNoPreference(value: string): boolean {
  const parts = rawListParts(value);
  return parts.length > 0 && parts.every((part) => isNoPreferenceAnswer(part));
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

function addItems(facts: WishFacts, topic: Topic, items: string[], markAnswered = false): void {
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
  if (items.length > 0 || topic === "sizes" || markAnswered) addAnswered(facts, topic);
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
  const trimmed = text.replace(/[’‘]/g, "'").trim();
  if (!trimmed) return facts;

  if (isNoPreferenceAnswer(trimmed.replace(/\s+/g, " "))) {
    if (pending) addAnswered(facts, pending);
    return facts;
  }

  let sawNoPreference = false;
  const uncued: string[] = [];

  for (const originalClause of clausesOf(trimmed)) {
    const prepared = stripLeadingNoncommittalSegments(originalClause);
    sawNoPreference = sawNoPreference || prepared.found;
    const clause = prepared.text;
    if (!clause) continue;

    const cue = CUES.find((candidate) => candidate.pattern.test(clause));
    if (!cue) {
      uncued.push(clause);
      continue;
    }

    const body = cue.pattern.exec(clause)?.[1] ?? "";
    const items = splitList(body);
    const noPreferenceBody = body.trim() === "" || listIsOnlyNoPreference(body);
    addItems(facts, cue.topic, items, noPreferenceBody);
  }

  harvestAttributes(trimmed, facts, pending);
  if (facts.sizes.length > 0) addAnswered(facts, "sizes");

  if (pending && !facts.answered.includes(pending)) {
    const candidate = uncued.join(", ");
    const items = splitList(candidate);
    if (items.length > 0) {
      addItems(facts, pending, items);
    } else if (sawNoPreference || isNoPreferenceAnswer(candidate) || listIsOnlyNoPreference(candidate)) {
      addAnswered(facts, pending);
    }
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
