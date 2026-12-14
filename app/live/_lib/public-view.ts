import type {
  AgentEvent,
  AgentName,
  AgentRun,
  Assignment,
  Game,
  GameState,
  GuardianEvent,
  Message,
  Payment,
  PaymentStatus,
  Player,
  PlayerState,
  Poll
} from "@/lib/types";
import { isMockPayment } from "@/lib/agents/treasurer/view";
import { looksLikeContact, maskHandle, maskText } from "./mask";
import { mockWorkshopEvents, toWorkshopEvent, type WorkshopEvent } from "./workshop";

export const ROSTER = [
  "conductor",
  "matchmaker",
  "interviewer",
  "giftscout",
  "treasurer",
  "guardian",
  "santa"
] as const satisfies readonly AgentName[];

export type LiveMoment = "board" | "block" | "paid" | "reveal";

export interface PublicPlayer {
  id: string;
  label: string;
  handleMasked: string;
  state: PlayerState;
}

export interface PublicFeedItem {
  id: string;
  at: string;
  agent: AgentName;
  action: string;
  outcome: string;
}

export interface PublicBlock {
  id: string;
  at: string;
  ruleId: string;
  redactedText: string;
  reason: string;
}

/** Shown in place of any amount for demo/test payments. */
export const TEST_PAYMENT_LABEL = "Test payment";

export interface PublicPayment {
  id: string;
  playerLabel: string;
  /** Always 0 for test payments so no amount reaches the board. */
  amountMinor: number;
  currency: string;
  status: PaymentStatus;
  mock: boolean;
}

export interface PublicPoll {
  id: string;
  purpose: string;
  options: { optionId: string; text: string; votes: number }[];
  closesAt: string;
  resultOptionId: string | null;
}

/**
 * Shape of a drawn pair. The public board never carries these: matches go out in
 * private Santa DMs only, so `pairs` is null in every public view, even after reveal.
 */
export interface PublicPair {
  giverLabel: string;
  receiverLabel: string;
}

export interface PublicReferrals {
  referredGames: number;
  distinctSources: number;
  source: "database" | "unavailable";
}

export interface PublicAgent {
  name: (typeof ROSTER)[number];
  active: boolean;
}

export interface PublicLiveView {
  mock: boolean;
  game: {
    code: string;
    name: string;
    state: GameState;
    isDemo: boolean;
    currency: string;
    budgetMinor: number;
  };
  players: PublicPlayer[];
  polls: PublicPoll[];
  feed: PublicFeedItem[];
  blocks: PublicBlock[];
  leaksBlocked: number;
  payments: PublicPayment[];
  assignmentCount: number;
  revealed: boolean;
  /** Always null: pairs are never shown on this board, even after reveal. Count-only via assignmentCount. */
  pairs: PublicPair[] | null;
  referrals: PublicReferrals;
  agents: PublicAgent[];
  workshop: WorkshopEvent[];
}

export interface LiveRecords {
  game: Game;
  players: Player[];
  polls: Poll[];
  messages: Message[];
  runs: AgentRun[];
  guardianEvents: GuardianEvent[];
  payments: Payment[];
  assignments: Assignment[];
  referrals: PublicReferrals;
  demoMode: boolean;
  workshopEvents?: AgentEvent[];
}

const BANNED_KEYS = new Set([
  "handle",
  "checkout_url",
  "giver_id",
  "receiver_id",
  "dm_chat_id",
  "linq_payment_request_id",
  "body_redacted",
  "ref_code",
  "organiser_player_id",
  "intended_text_hash"
]);

export function parseMoment(value: string | null | undefined): LiveMoment {
  if (value === "block" || value === "paid" || value === "reveal") return value;
  return "board";
}

export function isMockCode(code: string): boolean {
  return code.trim().toUpperCase() === "MOCK";
}

export function playerLabel(player: Player | undefined): string {
  if (!player) return "Player";
  if (looksLikeContact(player.display_name)) return maskHandle(player.display_name);
  return player.display_name;
}

function clip(text: string): string {
  const masked = maskText(text).replace(/\s+/g, " ").trim();
  if (masked.length <= 180) return masked;
  return `${masked.slice(0, 177)}…`;
}

/**
 * Synthetic public key for one operational id. The public board JSON never carries UUID-shaped
 * database ids; this FNV-1a hash is stable for the same id, so keys survive SSE refreshes,
 * without exposing the shape or ordering of the underlying rows.
 */
export function publicKey(prefix: string, id: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${prefix}_${(hash >>> 0).toString(36)}`;
}

export function toPublicView(records: LiveRecords): PublicLiveView {
  const revealed = records.game.state === "REVEALED" || records.game.state === "CLOSED";
  const byId = new Map(records.players.map((player) => [player.id, player]));
  const mockPayments = records.demoMode || records.game.is_demo;

  const players = records.players.map((player) => ({
    id: publicKey("p", player.id),
    label: playerLabel(player),
    handleMasked: maskHandle(player.handle),
    state: player.state
  }));

  const feed: PublicFeedItem[] = [
    ...records.messages.map((message) => ({
      id: publicKey("m", message.id),
      at: message.created_at,
      agent: message.agent,
      action: clip(message.body_redacted),
      outcome: message.guardian_verdict
    })),
    ...records.runs.map((run) => ({
      id: publicKey("r", run.id),
      at: run.created_at,
      agent: run.agent,
      action: clip(run.error ?? run.output_summary ?? "Run recorded"),
      outcome: run.error ? "error" : "ok"
    }))
  ]
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, 40);

  const blocks = records.guardianEvents
    .filter((event) => event.verdict === "blocked")
    .map((event) => ({
      id: publicKey("g", event.id),
      at: event.created_at,
      ruleId: event.rule_id,
      redactedText: clip(event.intended_text_redacted),
      reason: clip(event.reason)
    }))
    .sort((a, b) => (a.at < b.at ? 1 : -1));

  const activeAgents = new Set(feed.map((item) => item.agent));

  return {
    mock: records.game.is_demo && records.game.code.toUpperCase() === "MOCK",
    game: {
      code: records.game.code,
      name: records.game.name,
      state: records.game.state,
      isDemo: records.game.is_demo,
      currency: records.game.currency,
      budgetMinor: records.game.budget_minor
    },
    players,
    polls: records.polls.map((poll) => ({
      id: publicKey("poll", poll.id),
      purpose: poll.purpose,
      options: poll.options_json.map((option) => ({
        optionId: publicKey("opt", option.option_id),
        text: option.text,
        votes: option.votes
      })),
      closesAt: poll.closes_at,
      resultOptionId: poll.result_option_id ? publicKey("opt", poll.result_option_id) : null
    })),
    feed,
    blocks,
    leaksBlocked: blocks.length,
    payments: records.payments.map((payment) => {
      const mock = mockPayments || isMockPayment(payment);
      return {
        id: publicKey("pay", payment.id),
        playerLabel: playerLabel(byId.get(payment.player_id)),
        amountMinor: mock ? 0 : payment.amount_minor,
        currency: payment.currency,
        status: payment.status,
        mock
      };
    }),
    assignmentCount: records.assignments.length,
    revealed,
    // Never the pairing: matches are only ever sent in private Santa DMs.
    pairs: null,
    referrals: records.referrals,
    agents: ROSTER.map((name) => ({
      name,
      active: activeAgents.has(name)
    })),
    workshop: workshopFrom(records)
  };
}

function workshopFrom(records: LiveRecords): WorkshopEvent[] {
  const stored = records.workshopEvents ?? [];
  if (stored.length > 0) {
    return stored
      .flatMap((row) => {
        const event = toWorkshopEvent({
          id: publicKey("w", row.id),
          at: row.created_at,
          agent: row.agent,
          kind: row.kind,
          summary: row.summary
        });
        return event ? [event] : [];
      })
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }
  if (records.game.is_demo && records.game.code.toUpperCase() === "MOCK") return mockWorkshopEvents();
  return [];
}

export function assertPublicSafe(view: PublicLiveView): void {
  if (view.pairs !== null) {
    throw new Error("pairs must never appear in the public view, even after reveal");
  }
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      if (BANNED_KEYS.has(key)) throw new Error(`public view contained ${key}`);
      walk(child);
    }
  };
  walk(view);
  if (/\+\d{8,}/.test(JSON.stringify(view))) {
    throw new Error("public view contained a raw phone number");
  }
}

export const emptyReferrals: PublicReferrals = {
  referredGames: 0,
  distinctSources: 0,
  source: "unavailable"
};
