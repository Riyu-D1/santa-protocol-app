import type { GameState } from "@/lib/types";
import type { WorkshopKind } from "@/lib/workshop/summary";
import { TEST_PAYMENT_LABEL, type PublicLiveView, type PublicPair } from "./public-view";
import { playerInitials, type WorkshopAgentId, type WorkshopEvent } from "./workshop";

/**
 * Scene beats: the ordered list of things the workshop scene plays.
 * Every beat comes from a real workshop event, except "reveal", which comes from view.revealed.
 */

export type BeatKind = WorkshopKind | "reveal";

export interface SceneBeat {
  id: string;
  /** 0-based position in the played order. */
  seq: number;
  kind: BeatKind;
  /** The bot that acts. */
  agent: WorkshopAgentId;
  /** Real, count-only summary text shown in the speech bubble. */
  summary: string;
  /** Previous acting bot when it differs: it carries a gift box over (handoff). */
  handoffFrom: WorkshopAgentId | null;
  at: string;
}

export interface ScenePlayer {
  id: string;
  label: string;
  initials: string;
  /** True once a played player_added beat has moved this player into the group chat. */
  inChat: boolean;
}

export interface ScenePayment {
  id: string;
  label: string;
  /** True when the payment succeeded; the Treasurer stamps it. */
  stamped: boolean;
  /** True for labelled mock/demo payments. */
  mock: boolean;
  /** Ticket text: "Test payment" for demo/test rows, otherwise "Paid" or "Requested". */
  statusLabel: string;
}

export interface ScenePoll {
  purpose: string;
  options: { id: string; text: string; votes: number }[];
}

export type ScenePhase = "Lobby" | "Group chat" | "Wishlists" | "Gift search" | "Draw" | "Budget" | "Payments" | "Revealed" | "Closed";

export interface SceneSnapshot {
  /** Players visible in the scene so far (joined). */
  players: ScenePlayer[];
  groupCreated: boolean;
  wishCount: number;
  searchCount: number;
  /** Count of drawn pairs. Never who has whom. */
  drawCount: number;
  payments: ScenePayment[];
  poll: ScenePoll | null;
  revealed: boolean;
  /** Pairs only after reveal, otherwise null. */
  pairs: PublicPair[] | null;
  phase: ScenePhase;
}

/** How long the scene holds each beat before the next one, in ms. */
export const SCENE_BEAT_MS: Record<BeatKind, number> = {
  join: 1400,
  group_created: 3200,
  player_added: 1400,
  wishlist: 3000,
  search: 3200,
  draw: 3200,
  budget: 2800,
  payment: 3000,
  reveal: 4000
};

/** 2D pacing: the simplified stage moves faster than the 3D scene. */
export const TIMELINE_BEAT_MS = 900;

/** Fixed system line for the reveal beat. Count-free and name-free, so it is always public. */
export const REVEAL_SUMMARY = "The draw is revealed.";

const LOBBY_STATES: ReadonlySet<GameState> = new Set<GameState>(["DRAFT", "OPEN"]);

export function isLobbyState(state: GameState): boolean {
  return LOBBY_STATES.has(state);
}

/** One beat per real workshop event, in order, plus a reveal beat only when the game is revealed. */
export function sceneBeats(events: WorkshopEvent[], view: PublicLiveView): SceneBeat[] {
  const beats: SceneBeat[] = events.map((event, seq) => {
    const previous = seq > 0 ? events[seq - 1] : undefined;
    return {
      id: event.id,
      seq,
      kind: event.kind,
      agent: event.agent,
      summary: event.summary,
      handoffFrom: previous && previous.agent !== event.agent ? previous.agent : null,
      at: event.at
    };
  });
  if (view.revealed) {
    const last = events.at(-1);
    beats.push({
      id: "reveal",
      seq: beats.length,
      kind: "reveal",
      agent: "santa",
      summary: REVEAL_SUMMARY,
      handoffFrom: last && last.agent !== "santa" ? last.agent : null,
      at: last?.at ?? ""
    });
  }
  return beats;
}

/** First whole number in a summary, e.g. "Gift Scout found 3 candidates." -> 3. */
export function countFromSummary(summary: string): number | null {
  const match = /\d+/.exec(summary);
  if (!match) return null;
  const value = Number(match[0]);
  return Number.isFinite(value) ? value : null;
}

function latest(played: SceneBeat[], kind: BeatKind): SceneBeat | null {
  for (let index = played.length - 1; index >= 0; index -= 1) {
    const beat = played[index];
    if (beat?.kind === kind) return beat;
  }
  return null;
}

const PHASE_BY_KIND: Record<BeatKind, ScenePhase> = {
  join: "Lobby",
  group_created: "Group chat",
  player_added: "Group chat",
  wishlist: "Wishlists",
  search: "Gift search",
  draw: "Draw",
  budget: "Budget",
  payment: "Payments",
  reveal: "Revealed"
};

// Keyed loosely so the new OPEN -> DRAWN -> FINISHED lifecycle and the legacy
// pre-migration states both map sensibly; unknown future states fall back to Lobby.
const PHASE_BY_STATE: Partial<Record<GameState | "FINISHED", ScenePhase>> = {
  DRAFT: "Lobby",
  OPEN: "Lobby",
  POLLING: "Budget",
  LOCKED: "Budget",
  DRAWN: "Draw",
  INTERVIEWING: "Wishlists",
  COLLECTING: "Payments",
  READY: "Payments",
  REVEALED: "Revealed",
  FINISHED: "Closed",
  CLOSED: "Closed",
  CANCELLED: "Closed",
  EXPIRED: "Closed"
};

/**
 * What the scene shows after the played beats. Counts only: never who has whom before reveal.
 * Live games without stored events still show their real players and state, with no invented beats.
 */
export function sceneSnapshot(view: PublicLiveView, played: SceneBeat[]): SceneSnapshot {
  const all = view.workshop;
  const has = (kind: WorkshopKind) => all.some((event) => event.kind === kind);
  const playedKind = (kind: BeatKind) => played.some((beat) => beat.kind === kind);
  const pastLobby = !isLobbyState(view.game.state);

  const joined = view.players.filter((player) => player.state !== "LEFT");
  let visible = joined.length;
  if (has("join")) {
    visible = played.reduce((most, beat, index) => {
      if (beat.kind !== "join") return most;
      const count = countFromSummary(beat.summary) ?? played.slice(0, index + 1).filter((b) => b.kind === "join").length;
      return Math.max(most, count);
    }, 0);
  }
  const inChatCount = has("player_added")
    ? played.filter((beat) => beat.kind === "player_added").length
    : pastLobby
      ? Number.POSITIVE_INFINITY
      : 0;
  const players: ScenePlayer[] = joined.slice(0, Math.min(visible, joined.length)).map((player, index) => ({
    id: player.id,
    label: player.label,
    initials: playerInitials(player.label),
    inChat: index < inChatCount
  }));

  const groupCreated = playedKind("group_created") || (!has("group_created") && pastLobby);

  const countOf = (kind: BeatKind) => {
    const beat = latest(played, kind);
    return beat ? countFromSummary(beat.summary) : null;
  };
  const wishCount = countOf("wishlist") ?? 0;
  const searchCount = countOf("search") ?? 0;
  const drawCount = countOf("draw") ?? (playedKind("draw") ? view.assignmentCount : 0);

  const moneyEvents = has("budget") || has("payment");
  const showPayments = !moneyEvents || playedKind("budget") || playedKind("payment");
  const payments: ScenePayment[] = showPayments
    ? view.payments.map((payment) => ({
        id: payment.id,
        label: payment.playerLabel,
        stamped: payment.status === "succeeded",
        mock: payment.mock,
        statusLabel: payment.mock ? TEST_PAYMENT_LABEL : payment.status === "succeeded" ? "Paid" : "Requested"
      }))
    : [];

  const lastPoll = view.polls.at(-1);
  const showPoll = !has("budget") || playedKind("budget");
  const poll: ScenePoll | null =
    showPoll && lastPoll
      ? {
          purpose: lastPoll.purpose,
          options: lastPoll.options.map((option) => ({ id: option.optionId, text: option.text, votes: option.votes }))
        }
      : null;

  const revealed = view.revealed && (playedKind("reveal") || all.length === 0);
  const pairs = revealed ? (view.pairs ?? null) : null;

  const last = played.at(-1);
  let phase: ScenePhase;
  if (revealed) phase = view.game.state === "CLOSED" ? "Closed" : "Revealed";
  else if (last) phase = PHASE_BY_KIND[last.kind];
  else if (all.length > 0) phase = "Lobby";
  else phase = PHASE_BY_STATE[view.game.state] ?? "Lobby";

  return { players, groupCreated, wishCount, searchCount, drawCount, payments, poll, revealed, pairs, phase };
}
