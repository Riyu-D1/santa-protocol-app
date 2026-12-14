import { createHash } from "node:crypto";
import type { OutboundIntent } from "../../types";
import type { Topic, WishFacts } from "./extract";
import { finishBubble } from "./format";

const INTRO =
  "Santa Protocol · Interviewer here. Ho ho, your interview is starting and the Secret Santa draw is already done 🎅.";
const FIRST_QUESTION =
  "One question at a time, short answers are fine, 'skip' is allowed, and STOP leaves the interview. What do you like, for example socks, coffee or anything?";
const ALREADY = "Santa Protocol · Interviewer here. I've already got your list, safe with me, and it stays private ✅.";
const COMPLETION_TAIL =
  "The draw is already done; Gift Scout uses your list secretly next, and Santa reveals once everyone's interviews and payments are done ✅.";
const OPTED_OUT = "Understood, you're out. I won't message you again, and take care ✅.";

const QUESTIONS: Record<Topic, string> = {
  likes: "What do you like, for example socks, coffee or anything?",
  dislikes: "What would you rather not receive, for example scented candles or novelty mugs?",
  sizes: "What size or colour fits, for example medium or navy?",
  nogos: "Any hard no-gos, for example gift cards or edible treats?"
};

const OPT_OUT_PHRASES = new Set([
  "stop",
  "leave",
  "quit",
  "unsubscribe",
  "opt out",
  "opt-out",
  "stop please",
  "please stop",
  "leave the interview",
  "stop the interview"
]);

export function isOptOut(text: string): boolean {
  // Whole-text match only: the first word of a wishlist reply ("Stop motion
  // animation kits") must never end the interview or leave the game.
  const normalised = text.trim().toLowerCase().replace(/[!?.]+$/g, "").replace(/\s+/g, " ");
  return OPT_OUT_PHRASES.has(normalised);
}

export function openingCopy(alreadyComplete: boolean): string[] {
  return alreadyComplete ? [ALREADY] : [INTRO, FIRST_QUESTION];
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

function preferenceItems(answer: WishFacts): string[] {
  return unique([
    ...answer.likes,
    ...answer.dislikes.map((item) => `not ${item}`),
    ...answer.sizes.map((item) => `size ${item}`),
    ...answer.colours.map((item) => `colour ${item}`),
    ...answer.noGos.map((item) => (/^no\s+/i.test(item) ? item : `no ${item}`))
  ]);
}

function clip(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  if (maxLength <= 0) return "";
  if (maxLength === 1) return "…";
  const sliced = value.slice(0, maxLength - 1);
  const boundary = sliced.lastIndexOf(" ");
  const base = boundary >= 4 ? sliced.slice(0, boundary) : sliced;
  return `${base.trimEnd()}…`;
}

function savedConfirmation(items: string[], maxLength: number): string {
  const full = `Saved: ${items.join(", ")}.`;
  if (full.length <= maxLength) return full;

  const firstOnly = `Saved: ${items[0]}.`;
  if (firstOnly.length <= maxLength) return firstOnly;

  const roomForFirst = maxLength - "Saved: .".length;
  if (roomForFirst >= 4) {
    const clipped = `Saved: ${clip(items[0], roomForFirst)}.`;
    if (clipped.length <= maxLength) return clipped;
  }

  const counted = `Saved ${items.length} ${items.length === 1 ? "thing" : "things"}.`;
  return counted.length <= maxLength ? counted : "Saved.";
}

function mediaFailureCopy(kind: string, maxLength: number): string {
  let copy = "I couldn't read that media.";
  if (kind === "photo") copy = "I couldn't read that photo.";
  if (kind === "voice") copy = "I couldn't read that voice note.";
  return copy.length <= maxLength ? copy : "I couldn't read that.";
}

function confirmationFor(
  answer: WishFacts,
  pending: Topic | null,
  mediaFailure: string | null,
  maxLength: number
): string {
  const items = preferenceItems(answer);
  if (items.length > 0) return savedConfirmation(items, maxLength);
  if ((pending && answer.answered.includes(pending)) || answer.answered.length > 0) {
    return "No preference noted.".length <= maxLength ? "No preference noted." : "Noted.";
  }
  if (mediaFailure) return mediaFailureCopy(mediaFailure, maxLength);
  return "Noted.";
}

export function followUpCopy(
  topic: Topic | null,
  alreadyComplete: boolean,
  answer?: WishFacts,
  pending: Topic | null = null,
  mediaFailure: string | null = null
): string {
  const next = topic ? QUESTIONS[topic] : COMPLETION_TAIL;
  const confirmationRoom = Math.max(0, 159 - next.length);
  let confirmation = "";
  if (answer) confirmation = confirmationFor(answer, pending, mediaFailure, confirmationRoom);
  else if (alreadyComplete) confirmation = "Noted.";
  return confirmation ? `${confirmation} ${next}` : next;
}

export function optOutCopy(): string {
  return OPTED_OUT;
}

function hashKey(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

export function intentFor(
  gameId: string,
  chatId: string,
  playerId: string,
  purpose: string,
  text: string,
  forbiddenNames: string[]
): OutboundIntent {
  return {
    gameId,
    chatId,
    parts: [{ type: "text", value: finishBubble(text, forbiddenNames) }],
    idempotencyKey: `game:${gameId}:interviewer:${purpose}:${playerId}`,
    agent: "interviewer"
  };
}

export function replyPurpose(text: string, mediaUrls: string[]): string {
  return `reply-${hashKey(`${text}\n${mediaUrls.join("|")}`)}`;
}

export function bubbleText(intent: OutboundIntent): string {
  return intent.parts.map((part) => (typeof part.value === "string" ? part.value : "")).join(" ");
}
