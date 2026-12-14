/**
 * Deterministic casual-command parsing for inbound texts.
 *
 * Players should never need exact magic words, but commands must never swallow a
 * plausible name, wish or interview answer. The rules therefore are:
 * - multi-word texts only match when the whole text is a known phrase;
 * - single words can carry a one-edit typo allowance, but only for HELP and
 *   STATUS (a mistyped STOP is low-stakes to miss, a false STOP is not);
 * - anything with digits is never a command.
 */

export type CasualCommand = "help" | "status" | "stop";

const HELP_PHRASES = [
  "help",
  "help me",
  "commands",
  "options",
  "what can i say",
  "what do i do",
  "what do i say",
  "how does this work",
  "how do i play",
  "how does this game work",
  "i need help",
  "im lost",
  "i'm lost",
  "confused"
] as const;

const STATUS_PHRASES = [
  "status",
  "where are we",
  "where am i",
  "what now",
  "what's happening",
  "whats happening",
  "what is happening",
  "what's next",
  "whats next",
  "what stage",
  "what stage are we at",
  "update",
  "progress",
  "how far are we",
  "what's the status",
  "whats the status"
] as const;

const STOP_PHRASES = [
  "stop",
  "leave",
  "unsubscribe",
  "opt out",
  "optout",
  "opt-out",
  "quit"
] as const;

export function normaliseCommandText(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s.!?,;:~*]+|[\s.!?,;:~*]+$/g, "");
}

function adjacentTransposition(first: string, second: string): boolean {
  if (first.length !== second.length) return false;
  const differences: number[] = [];
  for (let index = 0; index < first.length; index += 1) {
    if (first[index] !== second[index]) differences.push(index);
  }
  return (
    differences.length === 2 &&
    differences[1] === differences[0] + 1 &&
    first[differences[0]] === second[differences[1]] &&
    first[differences[1]] === second[differences[0]]
  );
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

/**
 * One-edit typo tolerance for the two purely informational commands. Restricted
 * to single words of at least four letters so short names and wish answers
 * ("Eve", "blue", "go") can never collapse into a command.
 */
function fuzzyHelpOrStatus(normalised: string): CasualCommand | null {
  if (normalised.includes(" ") || normalised.length < 4 || /\d/.test(normalised)) return null;
  for (const [command, word] of [
    ["help", "help"],
    ["status", "status"]
  ] as const) {
    const distance = adjacentTransposition(normalised, word)
      ? Math.min(levenshtein(normalised, word), 1)
      : levenshtein(normalised, word);
    if (distance === 1) return command;
  }
  return null;
}

export function parseCasualCommand(text: string): CasualCommand | null {
  const normalised = normaliseCommandText(text);
  if (!normalised || /\d/.test(normalised)) return null;
  if ((STOP_PHRASES as readonly string[]).includes(normalised)) return "stop";
  if ((HELP_PHRASES as readonly string[]).includes(normalised)) return "help";
  if ((STATUS_PHRASES as readonly string[]).includes(normalised)) return "status";
  return fuzzyHelpOrStatus(normalised);
}
