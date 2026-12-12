import type { WorkshopKind } from "@/lib/workshop/summary";
import type { PublicLiveView, PublicPair } from "./public-view";
import type { WorkshopAgentId, WorkshopEvent } from "./workshop";

/**
 * Scene beats: the ordered list of things the workshop scene plays.
 * Every beat comes from a real workshop event, except "reveal", which comes from view.revealed.
 * OWNER: shell worker implements the functions below (stubs for now) and their tests.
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

export function sceneBeats(events: WorkshopEvent[], view: PublicLiveView): SceneBeat[] {
  void view;
  return events.map((event, seq) => ({
    id: event.id,
    seq,
    kind: event.kind,
    agent: event.agent,
    summary: event.summary,
    handoffFrom: seq > 0 && events[seq - 1]?.agent !== event.agent ? (events[seq - 1]?.agent ?? null) : null,
    at: event.at
  }));
}

export function sceneSnapshot(view: PublicLiveView, played: SceneBeat[]): SceneSnapshot {
  void played;
  return {
    players: [],
    groupCreated: false,
    wishCount: 0,
    searchCount: 0,
    drawCount: 0,
    payments: [],
    poll: null,
    revealed: view.revealed,
    pairs: view.revealed ? view.pairs : null,
    phase: "Lobby"
  };
}
