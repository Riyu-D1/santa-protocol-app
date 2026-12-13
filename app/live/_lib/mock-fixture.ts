import type {
  AgentRun,
  Assignment,
  Game,
  GuardianEvent,
  Message,
  Payment,
  Player,
  Poll
} from "@/lib/types";
import { type LiveMoment, type LiveRecords, type PublicLiveView, type PublicReferrals, toPublicView } from "./public-view";

const GAME = "00000000-0000-4000-8000-000000000001";
const ADA = "00000000-0000-4000-8000-000000000002";
const BEN = "00000000-0000-4000-8000-000000000003";
const CHI = "00000000-0000-4000-8000-000000000004";
const AT = "2026-12-12T10:00:00.000Z";
const LATER = "2026-12-12T10:04:00.000Z";

function game(state: Game["state"], showPairs = false): Game {
  return {
    id: GAME,
    code: "MOCK",
    name: "MOCK North Pole desk",
    organiser_player_id: ADA,
    state,
    budget_minor: 2000,
    currency: "usd",
    exchange_date: "2026-12-24T18:00:00.000Z",
    join_deadline: "2026-12-20T21:00:00.000Z",
    group_chat_id: null,
    budget_poll_message_id: null,
    rules_json: {},
    is_demo: true,
    ref_code: "mock-ref-not-a-player",
    referred_by_game_id: null,
    host_handle: null,
    version: 1,
    finished_at: null,
    cancelled_at: null,
    viewer_token_hash: null,
    purged_at: null,
    created_at: AT,
    updated_at: LATER,
    // The public MOCK demo never exposes pair structure, even though the names
    // themselves are fake. Unit tests can opt into show_pairs explicitly when
    // exercising the token-gated host reveal behaviour.
    show_pairs: showPairs
  } as Game;
}

const players: Player[] = [
  {
    id: ADA,
    game_id: GAME,
    handle: "+447700900111",
    display_name: "Ada",
    dm_chat_id: null,
    state: "JOINED",
    consented_at: AT,
    is_outside_user: false,
    joined_via: "sms_link",
    handle_normalised: null,
    name_set_at: null,
    last_interaction_at: AT,
    left_at: null,
    reminded_no_name_at: null,
    created_at: AT,
    updated_at: AT
  },
  {
    id: BEN,
    game_id: GAME,
    handle: "+447700900222",
    display_name: "Ben",
    dm_chat_id: null,
    state: "JOINED",
    consented_at: AT,
    is_outside_user: false,
    joined_via: "sms_link",
    handle_normalised: null,
    name_set_at: null,
    last_interaction_at: AT,
    left_at: null,
    reminded_no_name_at: null,
    created_at: AT,
    updated_at: AT
  },
  {
    id: CHI,
    game_id: GAME,
    handle: "+447700900333",
    display_name: "Chi",
    dm_chat_id: null,
    state: "JOINED",
    consented_at: AT,
    is_outside_user: false,
    joined_via: "manual",
    handle_normalised: null,
    name_set_at: null,
    last_interaction_at: AT,
    left_at: null,
    reminded_no_name_at: null,
    created_at: AT,
    updated_at: AT
  }
];

const assignments: Assignment[] = [
  {
    id: "00000000-0000-4000-8000-000000000011",
    game_id: GAME,
    giver_id: ADA,
    receiver_id: BEN,
    drawn_at: AT,
    seed: "mock-seed",
    created_at: AT,
    updated_at: AT
  },
  {
    id: "00000000-0000-4000-8000-000000000012",
    game_id: GAME,
    giver_id: BEN,
    receiver_id: CHI,
    drawn_at: AT,
    seed: "mock-seed",
    created_at: AT,
    updated_at: AT
  },
  {
    id: "00000000-0000-4000-8000-000000000013",
    game_id: GAME,
    giver_id: CHI,
    receiver_id: ADA,
    drawn_at: AT,
    seed: "mock-seed",
    created_at: AT,
    updated_at: AT
  }
];

const polls: Poll[] = [
  {
    id: "00000000-0000-4000-8000-000000000021",
    game_id: GAME,
    purpose: "budget",
    linq_message_id: "mock-poll",
    options_json: [
      { option_id: "a", text: "$15", votes: 2 },
      { option_id: "b", text: "$20", votes: 1 },
      { option_id: "c", text: "$25", votes: 0 }
    ],
    closes_at: "2026-12-20T21:00:00.000Z",
    result_option_id: null,
    created_at: AT,
    updated_at: AT
  }
];

const messages: Message[] = [
  {
    id: "00000000-0000-4000-8000-000000000031",
    game_id: GAME,
    player_id: ADA,
    chat_id: "mock-chat",
    direction: "in",
    linq_message_id: null,
    kind: "text",
    body_redacted: "Ada joined from +447700900111",
    agent: "conductor",
    guardian_verdict: "allowed",
    created_at: "2026-12-12T10:01:00.000Z",
    updated_at: AT
  },
  {
    id: "00000000-0000-4000-8000-000000000032",
    game_id: GAME,
    player_id: null,
    chat_id: "mock-chat",
    direction: "out",
    linq_message_id: null,
    kind: "text",
    body_redacted: "Pick a budget cap, my friends. I'll close it at 9pm.",
    agent: "conductor",
    guardian_verdict: "allowed",
    created_at: "2026-12-12T10:02:00.000Z",
    updated_at: AT
  },
  {
    id: "00000000-0000-4000-8000-000000000033",
    game_id: GAME,
    player_id: null,
    chat_id: "mock-chat",
    direction: "out",
    linq_message_id: null,
    kind: "text",
    body_redacted: "Nice try. I can't say who has whom.",
    agent: "guardian",
    guardian_verdict: "blocked",
    created_at: "2026-12-12T10:05:00.000Z",
    updated_at: LATER
  }
];

const runs: AgentRun[] = [
  {
    id: "00000000-0000-4000-8000-000000000041",
    game_id: GAME,
    agent: "giftscout",
    input_ref: null,
    output_summary: "Three cosy ideas, all under the budget.",
    model: null,
    latency_ms: 420,
    error: null,
    created_at: "2026-12-12T10:03:00.000Z",
    updated_at: AT
  }
];

const guardianEvents: GuardianEvent[] = [
  {
    id: "00000000-0000-4000-8000-000000000051",
    game_id: GAME,
    intended_chat_id: "mock-chat",
    intended_text_hash: "mock-hash",
    intended_text_redacted: "A group message tried to name a pair.",
    rule_id: "G1",
    verdict: "blocked",
    reason: "A group chat message may never contain an assignment pair.",
    created_at: "2026-12-12T10:05:00.000Z",
    updated_at: LATER
  }
];

function payment(id: string, playerId: string, status: Payment["status"], amount: number): Payment {
  return {
    id,
    game_id: GAME,
    player_id: playerId,
    purpose: "pot",
    amount_minor: amount,
    currency: "usd",
    linq_payment_request_id: null,
    checkout_url: "https://pay.example.invalid/secret",
    status,
    card_message_id: null,
    paid_at: status === "succeeded" ? LATER : null,
    created_at: AT,
    updated_at: LATER
  };
}

export function mockRecords(moment: LiveMoment, referrals: PublicReferrals, showPairs = false): LiveRecords {
  const revealed = moment === "reveal";
  const adaPaid = moment === "paid" || moment === "reveal" || moment === "board";
  return {
    game: game(revealed ? "FINISHED" : "DRAWN", showPairs),
    players,
    polls,
    messages,
    runs,
    guardianEvents,
    payments: [
      payment("00000000-0000-4000-8000-000000000061", ADA, adaPaid ? "succeeded" : "requested", 2000),
      payment("00000000-0000-4000-8000-000000000062", BEN, revealed ? "succeeded" : "requested", 2000),
      payment("00000000-0000-4000-8000-000000000063", CHI, "requested", 2000)
    ],
    assignments,
    referrals,
    demoMode: true
  };
}

export function mockPublicView(moment: LiveMoment, referrals: PublicReferrals, showPairs = false): PublicLiveView {
  const view = toPublicView(mockRecords(moment, referrals, showPairs));
  return { ...view, mock: true };
}
