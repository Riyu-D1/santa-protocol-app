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
import { isMockPayment } from "@/lib/game/payments";
import { looksLikeContact } from "./mask";
import { mockWorkshopEvents, toWorkshopEvent, type WorkshopEvent } from "./workshop";

export const ROSTER = [
  "conductor",
  "matchmaker",
  "interviewer",
  "giftscout",
  "guardian",
  "santa"
] as const satisfies readonly AgentName[];

export type LiveMoment = "board" | "block" | "paid" | "reveal";

/**
 * Privacy lockdown (final public-launch spec): the board shows first names
 * and counts only. Never masked handles, player UUIDs, DM text, AI photo
 * descriptions, or pairs before FINISHED — and pairs only when the host has
 * toggled them visible. `id` here is a synthetic per-render key (`p1`, `p2` …),
 * never the database UUID.
 */
export interface PublicPlayer {
  id: string;
  label: string;
  state: PlayerState;
}

export interface PublicFeedItem {
  id: string;
  at: string;
  agent: AgentName;
  /** Fixed category label — never message text, never AI output. */
  action: string;
  outcome: string;
}

export interface PublicBlock {
  id: string;
  at: string;
  ruleId: string;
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
  "handleMasked",
  "checkout_url",
  "giver_id",
  "receiver_id",
  "dm_chat_id",
  "linq_payment_request_id",
  "body_redacted",
  "output_summary",
  "ref_code",
  "organiser_player_id",
  "intended_text_hash",
  "redactedText"
]);

export function parseMoment(value: string | null | undefined): LiveMoment {
  if (value === "block" || value === "paid" || value === "reveal") return value;
  return "board";
}

export function isMockCode(code: string): boolean {
  return code.trim().toUpperCase() === "MOCK";
}

function firstNameOnly(displayName: string | null | undefined, index: number): string {
  const value = (displayName ?? "").trim();
  if (!value || looksLikeContact(value)) return `Player ${index + 1}`;
  const first = value.split(/\s+/)[0] ?? "";
  if (!first || first.length > 24) return `Player ${index + 1}`;
  return first;
}

export function playerLabel(player: Player | undefined, index = 0): string {
  if (!player) return "Player";
  return firstNameOnly(player.display_name, index);
}

function gameFinished(state: GameState): boolean {
  return state === "FINISHED";
}

function showPairsEnabled(game: Game): boolean {
  // Host toggle, written by the conversation engine (SHOW PAIRS). Column lands
  // with the core-data migration; absent means hidden, which fails safe.
  return (game as { show_pairs?: unknown }).show_pairs === true;
}

function potPaymentsEnabled(): boolean {
  return process.env.FEATURE_POT_PAYMENTS === "true";
}

function budgetVotesEnabled(): boolean {
  return process.env.FEATURE_BUDGET_VOTE === "true";
}

function clipReason(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= 120) return clean;
  return `${clean.slice(0, 117)}…`;
}

export function toPublicView(records: LiveRecords): PublicLiveView {
  const finished = gameFinished(records.game.state);
  const pairsVisible = finished && showPairsEnabled(records.game);
  const byId = new Map(records.players.map((player, index) => [player.id, { player, index }]));
  const mockPayments = records.demoMode || records.game.is_demo;

  const players = records.players.map((player, index) => ({
    id: `p${index + 1}`,
    label: firstNameOnly(player.display_name, index),
    state: player.state
  }));

  // The feed carries fixed activity labels only. DM text (`body_redacted`) and
  // AI run summaries (which can embed photo descriptions) never reach the board.
  const feed: PublicFeedItem[] = [
    ...records.messages.map((message) => ({
      id: `m${message.id}`,
      at: message.created_at,
      agent: message.agent,
      action: message.guardian_verdict === "blocked" ? "Message screened" : "Message relayed",
      outcome: message.guardian_verdict
    })),
    ...records.runs.map((run) => ({
      id: `r${run.id}`,
      at: run.created_at,
      agent: run.agent,
      action: run.error ? "Hit a snag" : "Step completed",
      outcome: run.error ? "error" : "ok"
    }))
  ]
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, 40)
    // Feed rows need keys, not operational database identifiers. Re-key after
    // sorting so neither message nor agent-run UUIDs reach the public payload.
    .map((item, index) => ({ ...item, id: `f${index + 1}` }));

  const blocks = records.guardianEvents
    .filter((event) => event.verdict === "blocked")
    .map((event) => ({
      id: event.id,
      at: event.created_at,
      ruleId: event.rule_id,
      reason: clipReason(event.reason)
    }))
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .map((block, index) => ({ ...block, id: `b${index + 1}` }));

  const activeAgents = new Set(feed.map((item) => item.agent));

  const pairs = pairsVisible
    ? records.assignments.map((assignment) => ({
        giverLabel: playerLabel(byId.get(assignment.giver_id)?.player, byId.get(assignment.giver_id)?.index ?? 0),
        receiverLabel: playerLabel(byId.get(assignment.receiver_id)?.player, byId.get(assignment.receiver_id)?.index ?? 0)
      }))
    : null;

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
    polls: budgetVotesEnabled() ? records.polls.map((poll, pollIndex) => {
      const publicOptionId = new Map(poll.options_json.map((option, optionIndex) => [option.option_id, `o${optionIndex + 1}`]));
      return {
        id: `poll${pollIndex + 1}`,
        purpose: poll.purpose,
        options: poll.options_json.map((option, optionIndex) => ({
          optionId: `o${optionIndex + 1}`,
          text: option.text,
          votes: option.votes
        })),
        closesAt: poll.closes_at,
        resultOptionId: poll.result_option_id ? publicOptionId.get(poll.result_option_id) ?? null : null
      };
    }) : [],
    feed,
    blocks,
    leaksBlocked: blocks.length,
    payments: potPaymentsEnabled()
      ? records.payments.map((payment, paymentIndex) => {
          const mock = mockPayments || isMockPayment(payment);
          const entry = byId.get(payment.player_id);
          return {
            id: `pay${paymentIndex + 1}`,
            playerLabel: playerLabel(entry?.player, entry?.index ?? 0),
            amountMinor: mock ? 0 : payment.amount_minor,
            currency: payment.currency,
            status: payment.status,
            mock
          };
        })
      : [],
    assignmentCount: records.assignments.length,
    revealed: pairsVisible,
    pairs,
    referrals: emptyReferrals,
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
          id: row.id,
          at: row.created_at,
          agent: row.agent,
          kind: row.kind,
          summary: row.summary
        });
        return event ? [event] : [];
      })
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
      .map((event, index) => ({ ...event, id: `w${index + 1}` }));
  }
  if (records.game.is_demo && records.game.code.toUpperCase() === "MOCK") return mockWorkshopEvents();
  return [];
}

export function assertPublicSafe(view: PublicLiveView): void {
  if (!view.revealed && view.pairs !== null) {
    throw new Error("assignments were included before the host chose to show pairs");
  }
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      if (BANNED_KEYS.has(key)) throw new Error(`public view contained ${key}`);
      walk(child);
    }
  };
  walk(view);
  const json = JSON.stringify(view);
  if (/\+\d{8,}/.test(json)) {
    throw new Error("public view contained a raw phone number");
  }
  if (/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i.test(json)) {
    throw new Error("public view contained an internal UUID");
  }
  // Player UUIDs must never leak: player entries only carry synthetic keys.
  for (const player of view.players) {
    if (!/^p\d+$/.test(player.id)) throw new Error("public view contained a player UUID");
  }
}

export const emptyReferrals: PublicReferrals = {
  referredGames: 0,
  distinctSources: 0,
  source: "unavailable"
};
