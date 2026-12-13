import type { GameState } from "../game/states";

export type EngineGameState = GameState;
export type EnginePlayerState = "ACTIVE" | "LEFT";

export interface EngineGame {
  id: string;
  code: string;
  name: string;
  hostHandle: string;
  state: EngineGameState;
  budgetMinor: number | null;
  currency: string;
  exchangeDate: string | null;
  playerCap: number;
  viewerTokenHash: string | null;
  showPairs: boolean;
  groupRef: string | null;
  version: number;
  drawAnnouncedAt: string | null;
  drawnAt: string | null;
  finishedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EnginePlayer {
  id: string;
  gameId: string;
  handle: string;
  /** Provider direct-chat reference; maps to players.dm_chat_id and is never a group reference. */
  dmChatId: string | null;
  name: string | null;
  state: EnginePlayerState;
  isHost: boolean;
  lastInteractionAt: string;
  nameSetAt: string | null;
  joinedAt: string;
  leftAt: string | null;
  remindedNoNameAt: string | null;
}

export interface EngineAssignment {
  gameId: string;
  giverId: string;
  receiverId: string;
  seed: string;
}

export interface EngineExclusion {
  gameId: string;
  playerAId: string;
  playerBId: string;
}

export interface EngineInboundMedia {
  url: string;
  mime: string;
  kind: string;
}

export interface EngineInboundMessage {
  handle: string;
  text: string;
  providerMessageId?: string;
  chatRef?: string;
  receivedAt?: string;
  media?: EngineInboundMedia[];
}

export interface DirectMessageRequest {
  gameId: string | null;
  playerId: string | null;
  toHandle: string;
  /** Provider direct-chat reference when one is known; `toHandle` remains the canonical person. */
  toChatRef?: string | null;
  text: string;
  idempotencyKey: string;
  /** Legally required final compliance confirmation; bypasses suppression once. */
  system?: boolean;
  /** True only when this text answers an inbound text from the same recipient. */
  replyingToRecipient?: boolean;
}

export interface BroadcastRequest {
  gameId: string;
  gameCode?: string;
  text: string;
  idempotencyKey: string;
  groupRef?: string | null;
  /** True only for the draw announcement, the lifecycle point where progressive native group creation is permitted. */
  allowGroupCreate?: boolean;
  recipients?: Array<{ playerId: string; handle: string; name: string | null }>;
  /** Group/broadcast texts are normally proactive, so false is the safe default. */
  replyingToRecipient?: boolean;
}

export interface BroadcastResult {
  /** Existing or newly created provider-neutral group identifier. */
  groupRef?: string | null;
}

export type CommandIntent =
  | "help"
  | "stop"
  | "start"
  | "leave"
  | "join"
  | "name"
  | "wish"
  | "wishes"
  | "clearWishes"
  | "players"
  | "status"
  | "deleteMe"
  | "budget"
  | "date"
  | "exclude"
  | "include"
  | "kick"
  | "remind"
  | "draw"
  | "reopen"
  | "cancel"
  | "confirmCancel"
  | "renameGame"
  | "close"
  | "showPairs"
  | "routeGame"
  | "unknown";

export interface ParsedCommand {
  intent: CommandIntent;
  args: {
    code?: string;
    name?: string;
    wish?: string;
    amountMinor?: number;
    currency?: string;
    datePhrase?: string;
    firstName?: string;
    secondName?: string;
    raw?: string;
  };
  confidence: "exact" | "synonym" | "fuzzy" | "ai";
  matchedText: string;
}

export interface EngineAction {
  type: "direct" | "broadcast" | "blocked" | "schedule" | "log";
  text?: string;
  toHandle?: string;
  gameId?: string;
  detail?: string;
}

export interface EngineResult {
  handled: boolean;
  intent: CommandIntent;
  gameId?: string;
  actions: EngineAction[];
}

export interface GuardianDecision {
  verdict: "allow" | "rewrite" | "block";
  text: string;
  reason?: string;
}

export interface ViewerLink {
  url: string;
  tokenHash: string;
}

export interface ScheduledTaskRequest {
  gameId: string;
  kind: "open-game-host-nudge" | "unnamed-player-nudge" | "auto-finish";
  runAt: string;
  dedupeKey: string;
  playerId?: string;
}
