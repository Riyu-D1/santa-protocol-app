/**
 * Deterministic casual-command parsing for inbound texts.
 *
 * Players should never need exact magic words, but commands must never swallow a
 * plausible name, wish or interview answer. The rules therefore are:
 * - multi-word texts only match when the whole text is a known phrase;
 * - no fuzzy typo correction: real words sit one edit away from command words
 *   ("statue" vs "status"), and a wish or name must never become a command;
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

export function parseCasualCommand(text: string): CasualCommand | null {
  const normalised = normaliseCommandText(text);
  if (!normalised || /\d/.test(normalised)) return null;
  if ((STOP_PHRASES as readonly string[]).includes(normalised)) return "stop";
  if ((HELP_PHRASES as readonly string[]).includes(normalised)) return "help";
  if ((STATUS_PHRASES as readonly string[]).includes(normalised)) return "status";
  // No fuzzy typo correction: ordinary words sit one edit away from command
  // words ("statue" vs "status", "held" vs "help"), and a wish or interview
  // answer must never be swallowed as a command. Casualness comes from the
  // phrase lists above instead.
  return null;
}
