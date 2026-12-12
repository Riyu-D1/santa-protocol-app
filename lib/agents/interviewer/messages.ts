import { createHash } from "node:crypto";
import type { OutboundIntent } from "../../types";
import type { Topic } from "./extract";
import { finishBubble } from "./format";

const INTRO = "Santa Protocol · Interviewer here. Tell me what you'd love to unwrap, just your own wishes. 🎁";
const ASK = "Likes, dislikes, any sizes or colours, and the hard no-gos. Text STOP if you'd rather not.";
const ALREADY = "Santa Protocol · Interviewer here. I've already got your list, and it stays private. ✅";
const DONE = "Brilliant, that's plenty. I'll keep this to myself. ✅";
const UPDATED = "Noted, I've updated your list. Text STOP any time.";
const OPTED_OUT = "Understood, you're out. I won't message you again. ✅";

const QUESTIONS: Record<Topic, string> = {
  likes: "What would make you smile on Christmas morning? A photo works too.",
  dislikes: "Anything you'd rather not receive?",
  sizes: "Any sizes or colours I should know, if that fits?",
  nogos: "Any hard no-gos I must not cross?"
};

export function isOptOut(text: string): boolean {
  const first = text.trim().toLowerCase().replace(/[!?.]+$/g, "").split(/\s+/)[0] ?? "";
  return first === "stop" || first === "leave";
}

export function openingCopy(alreadyComplete: boolean): string[] {
  return alreadyComplete ? [ALREADY] : [INTRO, ASK];
}

export function followUpCopy(topic: Topic | null, alreadyComplete: boolean): string {
  if (topic) return QUESTIONS[topic];
  return alreadyComplete ? UPDATED : DONE;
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
