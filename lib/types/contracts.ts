import type { AgentName } from "./enums";
import type { Assignment, Exclusion, GiftIdea, Payment, WishProfile } from "./database";
import type { EventMedia, InternalEvent } from "./events";

export interface DrawPair {
  giver: string;
  receiver: string;
}

export interface DrawResult {
  pairs: DrawPair[];
  seed: string;
}

export type DrawExclusion = Pick<Exclusion, "player_a" | "player_b">;

export interface GuardianInput {
  gameId: string;
  chatId: string;
  chatKind: "group" | "dm";
  recipientPlayerIds: string[];
  text: string;
  attachments?: unknown[];
  agent: AgentName;
}

export interface GuardianContext {
  names: Record<string, string>;
  nicknames: Record<string, string[]>;
  handles: Record<string, string>;
  assignments: Array<Pick<Assignment, "giver_id" | "receiver_id">>;
}

export interface GuardianResult {
  verdict: "allow" | "block" | "rewrite";
  ruleId: string;
  reason: string;
  safeText?: string;
}

export interface OutboundPart {
  type: "text" | "link" | "media" | "app_clip" | "imessage_app" | (string & {});
  value?: string;
  attachment_id?: string;
  url?: string;
  sticker?: boolean;
  [key: string]: unknown;
}

export interface OutboundExperience {
  name: string;
  action: string;
  params: Record<string, unknown>;
}

export interface OutboundEffect {
  name: string;
  type: "screen" | "bubble";
}

export interface OutboundIntent {
  gameId: string;
  chatId: string;
  parts: OutboundPart[];
  effect?: OutboundEffect;
  experience?: OutboundExperience;
  idempotencyKey: string;
  agent: AgentName;
}

export interface OutboundSendResult {
  status: "sent" | "queued" | "blocked";
  messageId?: string;
}

export interface CreatePollResult {
  messageId: string;
  optionIds: string[];
}

export type { Assignment, EventMedia, GiftIdea, InternalEvent, Payment, WishProfile };
