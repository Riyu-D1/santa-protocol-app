import { GAME_CODE_ALPHABET as PUBLIC_GAME_CODE_ALPHABET } from "../game/codes";
import { parseBudgetMinor } from "../game/currency";
import type { ParsedCommand } from "./types";

export const GAME_CODE_ALPHABET = PUBLIC_GAME_CODE_ALPHABET;
const CODE_PATTERN = new RegExp(`\\b[${GAME_CODE_ALPHABET}]{6}\\b`, "u");

export const COMMAND_SYNONYMS = {
  help: ["help", "commands", "what can i say", "how does this work"],
  stop: ["stop", "unsubscribe", "opt out", "optout"],
  start: ["start", "unstop", "resubscribe", "opt in", "optin"],
  leave: ["leave", "leave game", "exit", "exit game"],
  wishes: ["wishes", "my list", "my wishes", "wishlist", "show wishes", "show my list"],
  clearWishes: ["clear wishes", "clear wishlist", "delete wishes", "reset wishes"],
  players: ["players", "who", "who is in", "whos in", "who's in", "list players"],
  status: ["status", "game status", "where are we"],
  deleteMe: ["delete me", "delete my data", "erase me", "erase my data"],
  remind: ["remind", "nudge", "remind players", "nudge players"],
  draw: ["draw", "go", "start the draw", "go ahead", "lets go", "let's go", "we're ready", "we are ready", "draw names"],
  reopen: ["reopen", "reopen draw", "undo draw"],
  cancel: ["cancel", "cancel game", "cancel the game"],
  confirmCancel: ["yes", "yes cancel", "confirm cancel"],
  close: ["close", "finish", "finish game", "close game", "end game"],
  showPairs: ["show pairs", "toggle pairs", "reveal pairs", "hide pairs"]
} as const;

function baseCommand(intent: ParsedCommand["intent"], args: ParsedCommand["args"], matchedText: string, confidence: ParsedCommand["confidence"] = "exact"): ParsedCommand {
  return { intent, args, confidence, matchedText };
}

export function normaliseCommandText(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s.!?,;:]+|[\s.!?,;:]+$/g, "");
}

function words(text: string): string[] {
  return normaliseCommandText(text).split(" ").filter(Boolean);
}

function levenshtein(first: string, second: string): number {
  const rows = Array.from({ length: first.length + 1 }, (_, row) => [row, ...Array<number>(second.length).fill(0)]);
  for (let column = 0; column <= second.length; column += 1) rows[0][column] = column;
  for (let row = 1; row <= first.length; row += 1) {
    for (let column = 1; column <= second.length; column += 1) {
      rows[row][column] = Math.min(
        rows[row - 1][column] + 1,
        rows[row][column - 1] + 1,
        rows[row - 1][column - 1] + (first[row - 1] === second[column - 1] ? 0 : 1)
      );
    }
  }
  return rows[first.length][second.length];
}

function adjacentTransposition(first: string, second: string): boolean {
  if (first.length !== second.length) return false;
  const differences: number[] = [];
  for (let index = 0; index < first.length; index += 1) {
    if (first[index] !== second[index]) differences.push(index);
  }
  return differences.length === 2
    && differences[1] === differences[0] + 1
    && first[differences[0]] === second[differences[1]]
    && first[differences[1]] === second[differences[0]];
}

function parseMoney(text: string): { amountMinor: number; currency?: string } | null {
  const parsed = parseBudgetMinor(text);
  if (!parsed || parsed.amountMinor > 10_000_000) return null;
  return { amountMinor: parsed.amountMinor, currency: parsed.currencyOverride };
}

function exactSynonym(normalised: string): keyof typeof COMMAND_SYNONYMS | null {
  for (const [intent, phrases] of Object.entries(COMMAND_SYNONYMS)) {
    if ((phrases as readonly string[]).includes(normalised)) return intent as keyof typeof COMMAND_SYNONYMS;
  }
  return null;
}

function fuzzySynonym(normalised: string): { intent: keyof typeof COMMAND_SYNONYMS; matchedText: string } | null {
  const inputWords = words(normalised);
  // Player names often look near-command-like ("Player0" in rehearsal data);
  // digits are never part of the command vocabulary, so do not fuzzy-correct
  // them into commands. Exact commands are still parsed before this point.
  if (inputWords.length === 0 || inputWords.length > 3 || /\d/.test(normalised)) return null;
  let best: { intent: keyof typeof COMMAND_SYNONYMS; matchedText: string; distance: number } | null = null;
  for (const [intent, phrases] of Object.entries(COMMAND_SYNONYMS)) {
    for (const phrase of phrases as readonly string[]) {
      const editDistance = levenshtein(normalised, phrase);
      const distance = adjacentTransposition(normalised, phrase) ? Math.min(editDistance, 1) : editDistance;
      // Fuzzy correction is a convenience, not a permission to swallow
      // plausible names. Short commands use a one-edit allowance only; "Eve"
      // must remain a name rather than becoming LEAVE.
      const allowance = phrase.length <= 7 ? 1 : phrase.length <= 12 ? 2 : 3;
      if (distance > 0 && distance <= allowance && (!best || distance < best.distance)) {
        best = { intent: intent as keyof typeof COMMAND_SYNONYMS, matchedText: phrase, distance };
      }
    }
  }
  return best ? { intent: best.intent, matchedText: best.matchedText } : null;
}

export function extractGameCodes(text: string): string[] {
  return [...text.toUpperCase().matchAll(new RegExp(CODE_PATTERN.source, "gu"))].map((match) => match[0]);
}

export function extractGameCode(text: string): string | null {
  return extractGameCodes(text)[0] ?? null;
}

export function parseCommand(input: string): ParsedCommand {
  const raw = input.trim();
  const normalised = normaliseCommandText(input);
  if (!normalised) return baseCommand("unknown", { raw }, raw);

  const joinMatch = /^(?:join|enter)(?:\s+game)?(?:\s+([a-hj-np-z2-9]{6}))?$/i.exec(normalised);
  if (joinMatch) {
    return baseCommand("join", { code: joinMatch[1]?.toUpperCase() }, raw);
  }

  const nameMatch = /^(?:name|my name is|call me)\s+(.+)$/i.exec(raw.trim());
  if (nameMatch && nameMatch[1].trim().length > 0) {
    return baseCommand("name", { name: nameMatch[1].trim().slice(0, 40) }, raw);
  }

  const wishMatch = /^(?:wish|add wish|i wish for|i would like)\s+(.+)$/i.exec(raw.trim());
  if (wishMatch && wishMatch[1].trim().length > 0) {
    return baseCommand("wish", { wish: wishMatch[1].trim().slice(0, 300) }, raw);
  }

  const budgetMatch = /^budget\s+(.+)$/i.exec(raw.trim());
  if (budgetMatch) {
    const parsed = parseMoney(budgetMatch[1]);
    return parsed
      ? baseCommand("budget", { amountMinor: parsed.amountMinor, currency: parsed.currency }, raw)
      : baseCommand("budget", {}, raw);
  }

  const dateMatch = /^date\s+(.+)$/i.exec(raw.trim());
  if (dateMatch) return baseCommand("date", { datePhrase: dateMatch[1].trim().slice(0, 80) }, raw);

  const pairMatch = /^(exclude|couple|include)\s+(.+?)\s+(?:and\s+)?([^\s,]+(?:\s+[^\s,]+)?)$/i.exec(raw.trim());
  if (pairMatch) {
    const rest = raw.trim().replace(/^(exclude|couple|include)\s+/i, "");
    const names = rest.split(/\s*,\s*|\s+and\s+/i).map((part) => part.trim()).filter(Boolean);
    if (names.length === 2) {
      return baseCommand(pairMatch[1].toLowerCase() === "include" ? "include" : "exclude", { firstName: names[0], secondName: names[1] }, raw);
    }
    const bits = rest.split(/\s+/).filter(Boolean);
    if (bits.length === 2) {
      return baseCommand(pairMatch[1].toLowerCase() === "include" ? "include" : "exclude", { firstName: bits[0], secondName: bits[1] }, raw);
    }
    return baseCommand(pairMatch[1].toLowerCase() === "include" ? "include" : "exclude", {}, raw);
  }

  const kickMatch = /^(?:kick|remove)\s+(.+)$/i.exec(raw.trim());
  if (kickMatch) return baseCommand("kick", { name: kickMatch[1].trim() }, raw);

  const renameMatch = /^rename\s+game\s+(.+)$/i.exec(raw.trim());
  if (renameMatch) return baseCommand("renameGame", { name: renameMatch[1].trim().slice(0, 60) }, raw);

  const exact = exactSynonym(normalised);
  if (exact) {
    return baseCommand(exact, {}, raw);
  }

  for (const embeddedForCommand of extractGameCodes(raw)) {
    const withoutCode = raw.replace(new RegExp(`\\b${embeddedForCommand}\\b`, "i"), "").trim();
    if (!withoutCode) continue;
    const parsedWithoutCode = parseCommand(withoutCode);
    if (parsedWithoutCode.intent !== "unknown" && parsedWithoutCode.intent !== "routeGame") {
      return {
        ...parsedWithoutCode,
        args: { ...parsedWithoutCode.args, code: embeddedForCommand },
        matchedText: raw
      };
    }
  }

  const fuzzy = fuzzySynonym(normalised);
  if (fuzzy) {
    return baseCommand(fuzzy.intent, {}, raw, "fuzzy");
  }

  return baseCommand("unknown", { raw }, raw);
}
