import { hashViewerToken } from "../game/viewer-token";

/**
 * Deterministic public-surface privacy fixture. It exists only when both
 * DATABASE_CLIENT=fake and E2E_SEED_PUBLIC_GAME=true are set by the local
 * Playwright harness. The numbers are reserved fake +1555 numbers, never real
 * participants. Sensitive strings are intentionally present in the database so
 * tests prove that public pages and APIs do not render them.
 */
export const e2ePublicGameCode = "E2EABC";
export const e2ePublicViewerToken = "0123456789abcdef0123456789abcdef";

export const e2ePublicIds = {
  game: "00000000-0000-4000-8000-000000000101",
  host: "00000000-0000-4000-8000-000000000102",
  guestA: "00000000-0000-4000-8000-000000000103",
  guestB: "00000000-0000-4000-8000-000000000104",
  assignment: "00000000-0000-4000-8000-000000000105",
  message: "00000000-0000-4000-8000-000000000106",
  run: "00000000-0000-4000-8000-000000000107",
  guardian: "00000000-0000-4000-8000-000000000108",
  wish: "00000000-0000-4000-8000-000000000109"
} as const;

export const e2ePublicHandles = {
  host: "+15550000101",
  guestA: "+15550000102",
  guestB: "+15550000103"
} as const;

export const e2eSensitiveText = {
  dm: "Alex Fixture is buying for Maya Fixture. Private DM text must never appear publicly.",
  aiDescription: "AI photo description: a blue ceramic vase beside a walnut bookshelf.",
  wish: "loves fountain pens and dislikes scented candles"
} as const;

const now = "2026-12-01T12:00:00.000Z";

export function e2ePublicSeed(): Record<string, object[]> {
  const game = {
    id: e2ePublicIds.game,
    code: e2ePublicGameCode,
    name: "E2E privacy fixture",
    organiser_player_id: e2ePublicIds.host,
    state: "DRAWN",
    budget_minor: 2500,
    currency: "gbp",
    exchange_date: "2026-12-24T18:00:00.000Z",
    join_deadline: null,
    group_chat_id: null,
    budget_poll_message_id: null,
    rules_json: {},
    is_demo: false,
    ref_code: "e2e-privacy-ref",
    referred_by_game_id: null,
    host_handle: e2ePublicHandles.host,
    version: 1,
    finished_at: null,
    cancelled_at: null,
    viewer_token_hash: hashViewerToken(e2ePublicViewerToken),
    show_pairs: false,
    group_ref: null,
    purged_at: null,
    created_at: now,
    updated_at: now
  };

  const players = [
    {
      id: e2ePublicIds.host,
      game_id: e2ePublicIds.game,
      handle: e2ePublicHandles.host,
      display_name: "Alex Fixture",
      dm_chat_id: "dm-host-secret",
      state: "CONSENTED",
      consented_at: now,
      is_outside_user: false,
      joined_via: "manual",
      handle_normalised: e2ePublicHandles.host,
      name_set_at: now,
      created_at: now,
      updated_at: now
    },
    {
      id: e2ePublicIds.guestA,
      game_id: e2ePublicIds.game,
      handle: e2ePublicHandles.guestA,
      display_name: "Maya Fixture",
      dm_chat_id: "dm-maya-secret",
      state: "CONSENTED",
      consented_at: now,
      is_outside_user: false,
      joined_via: "manual",
      handle_normalised: e2ePublicHandles.guestA,
      name_set_at: now,
      created_at: now,
      updated_at: now
    },
    {
      id: e2ePublicIds.guestB,
      game_id: e2ePublicIds.game,
      handle: e2ePublicHandles.guestB,
      display_name: "Jo Fixture",
      dm_chat_id: "dm-jo-secret",
      state: "CONSENTED",
      consented_at: now,
      is_outside_user: false,
      joined_via: "manual",
      handle_normalised: e2ePublicHandles.guestB,
      name_set_at: now,
      created_at: now,
      updated_at: now
    }
  ];

  return {
    games: [game],
    players,
    assignments: [
      {
        id: e2ePublicIds.assignment,
        game_id: e2ePublicIds.game,
        giver_id: e2ePublicIds.host,
        receiver_id: e2ePublicIds.guestA,
        drawn_at: now,
        seed: "e2e-privacy-seed",
        created_at: now,
        updated_at: now
      }
    ],
    messages: [
      {
        id: e2ePublicIds.message,
        game_id: e2ePublicIds.game,
        player_id: e2ePublicIds.host,
        chat_id: "dm-host-secret",
        direction: "out",
        linq_message_id: null,
        kind: "text",
        body_redacted: e2eSensitiveText.dm,
        agent: "matchmaker",
        guardian_verdict: "allowed",
        created_at: now,
        updated_at: now
      }
    ],
    agent_runs: [
      {
        id: e2ePublicIds.run,
        game_id: e2ePublicIds.game,
        agent: "interviewer",
        input_ref: "e2e-photo",
        output_summary: e2eSensitiveText.aiDescription,
        model: "fixture-model",
        latency_ms: 10,
        error: null,
        created_at: now,
        updated_at: now
      }
    ],
    guardian_events: [
      {
        id: e2ePublicIds.guardian,
        game_id: e2ePublicIds.game,
        intended_chat_id: "dm-host-secret",
        intended_text_hash: "fixture-hash",
        intended_text_redacted: "[redacted fixture leak attempt]",
        rule_id: "pair-in-dm",
        verdict: "blocked",
        reason: "assignment details must stay private",
        created_at: now,
        updated_at: now
      }
    ],
    wishes: [
      {
        id: e2ePublicIds.wish,
        game_id: e2ePublicIds.game,
        player_id: e2ePublicIds.guestA,
        likes: ["fountain pens"],
        dislikes: ["scented candles"],
        sizes_json: {},
        notes: e2eSensitiveText.wish,
        source: "text",
        raw_ref: null,
        vision_summary: e2eSensitiveText.aiDescription,
        created_at: now,
        updated_at: now
      }
    ]
  };
}
