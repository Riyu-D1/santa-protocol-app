# Architecture

## Runtime sequence

```text
provider webhook
  -> adapter signature verification + normalisation
  -> webhook_events atomic dedupe claim
  -> inbound_jobs durable row
  -> fast 200 response (target < 2 s)
  -> next/server after() small job sweep

job sweep (/api/webhooks/* continuation or /api/jobs/run)
  -> claim inbound/outbox/scheduled rows with conditional updates
  -> conversation engine for inbound messages
  -> Postgres-backed game/player/assignment state
  -> Guardian screen for every outbound text
  -> durable outbox
  -> atomic provider rate windows
  -> selected messaging provider

scheduled_tasks
  -> host/player nudges
  -> automatic finish
  -> daily retention sweep
```

## Modules

- `lib/engine`: command parser, multi-game routing, lifecycle orchestration, deterministic fallback behaviour, copy, media wishlist input, Postgres conversation store.
- `lib/messaging`: vendor-neutral provider contract, registry, Guardian-aware messenger, durable outbox, webhook intake, job runner and database messaging store.
- `lib/messaging/adapters`: concrete Linq, Twilio, fake and console adapters. Core modules must not import these directly; ESLint enforces the boundary outside `lib/messaging` and test harnesses.
- `lib/agents/conductor`: production assembly for engine, scheduler, Guardian and job integration.
- `lib/agents/matchmaker`: pure deterministic draw algorithm, property-tested.
- `lib/agents/interviewer`: deterministic wishlist normalisation helpers.
- `lib/agents/giftscout`: deterministic budget-aware ideas plus optional constrained AI ideas.
- `lib/guardian`: deterministic final outbound safety gate; fail closed.
- `lib/ai`: optional vendor-neutral OpenAI-compatible client with structured output, vision and transcription, timeouts, one retry, token/cost caps and redacted logging.
- `lib/trust`: compliance keyword handling, suppression, deletion and retention wrappers.
- `lib/db`: typed database abstraction, conditional updates, unique-aware `FakeDatabaseClient`, table helpers.
- `app`: public web surfaces, operator admin, API routes and provider webhooks.

## Provider contract

`MessagingProvider` exposes:

- `capabilities`: groups, polls, effects, rich cards, maximum group size, provider per-minute/per-day limits
- `sendText(to, text, idempotencyKey)`
- optional `createGroup`, `addToGroup`, `sendToGroup`, `createPoll`
- `verifyWebhook(rawBody, headers, url?) -> InboundEvent[]`
- `normaliseHandle(handle)`

`InboundEvent` is provider-independent: provider name, provider event/message ids, direct/group flag, chat reference, sender handle, text, media and raw payload. Engine input is deliberately smaller and never includes vendor modules.

## API routes

| Route | Purpose |
| --- | --- |
| `POST /api/webhooks/linq` | verified Linq webhook intake |
| `POST /api/webhooks/twilio` | verified Twilio webhook intake, empty TwiML response |
| `POST /api/webhooks/fake` | fake-provider local/integration intake |
| `POST /api/linq/webhook` | temporary Linq alias for already registered URLs |
| `POST /api/messaging/webhook` | generic compatibility alias for the configured provider |
| `GET/POST /api/jobs/run` | protected bounded job/retention sweep |
| `GET /api/health` | health check |
| `GET /api/dashboard/state` | token-gated public-safe live-board state |
| `GET /api/dashboard/stream` | token-gated live-board event stream |
| `GET /api/join-info` | copy/link helper only; never lists strangers' game codes |
| `POST /api/privacy/delete` | operator/user privacy deletion support |
| `/admin/session` | origin-checked operator session/actions |

## Domain lifecycle

Canonical states are exactly `OPEN -> DRAWN -> FINISHED`, plus `CANCELLED`. Canonical player states are `JOINED` in the database schema and `ACTIVE`/`LEFT` at the engine port boundary; the store maps them. The forward migration `20261215103100_canonical_player_states.sql` tightens database player states to `JOINED`/`LEFT` after mapping legacy participant states.

Draw and reopen use the RPCs `engine_perform_draw` and `engine_reopen_draw` when available. Each RPC performs its critical section in one database transaction. Portable fallback paths use conditional updates with `games.version`. `REOPEN` is impossible after `draw_announced_at` is set.

## Tables and important columns

- `games`: `code`, `host_handle`, `state`, `version`, `budget_minor`, `currency`, `exchange_date`, `viewer_token_hash`, `show_pairs`, `group_ref`, `player_cap`, `draw_announced_at`, `drawn_at`, `finished_at`, `cancelled_at`, `purged_at`
- `players`: `game_id`, `handle`, `handle_normalised`, `display_name`, `state`, `dm_chat_id`, `name_set_at`, `last_interaction_at`, `left_at`, `reminded_no_name_at`
- `assignments`: one row per giver/receiver plus deterministic seed
- `wishes`: per-player wishlist content
- `webhook_events`: provider event/message dedupe rows, raw payload retained briefly
- `inbound_jobs`: normalised webhook event payload, status, attempts, run-at, dedupe key
- `outbox`: durable outbound row with idempotency key, provider, recipient hash, payload JSON, next attempt, claim timestamp, status (`queued`, `sending`, `sent`, `failed`, `dead`)
- `scheduled_tasks`: nudges, auto-finish and retention with unique dedupe keys
- `send_windows`: atomic provider/recipient rate counters
- `opt_outs`: salted handle hash plus opt-out/re-enable timestamps
- `engine_pending_routes`, `engine_cancel_confirmations`, `engine_help_replies`, `engine_unmatched_phrases`, `engine_game_flags`: server-side conversation state that must survive serverless instances
- `agent_events`: public-safe fixed-category Elf Workshop beats
- legacy domain tables such as polls/payments remain for migration compatibility but are inert in the default engine

Indexes cover normalised-handle lookup, game state/host lookup, due inbound/scheduled work and outbox claiming. `engine_list_memberships(handle)` is the single joined production lookup for active memberships; older databases during rolling deploy fall back to portable queries.

## Messaging durability

Outbound order:

1. Engine or compliance code requests a direct/broadcast/group-create send.
2. Guardian screens game-scoped content. Legally required compliance confirmations use the system path but are still deterministic fixed copy.
3. Messenger writes an idempotent outbox row.
4. `flushOutbox` conditionally claims `queued` rows to `sending`.
5. Atomic `send_windows` counters enforce provider per-minute/per-day caps, one direct text per recipient per two seconds, and twenty non-reply texts per recipient per hour.
6. Provider send succeeds or the row is retried with exponential backoff/`Retry-After`, capped at eight attempts.
7. Failed native group creation falls back to durable direct fan-out rows; correctness never depends on native groups.

## AI boundary

No AI is required. `createAiClient` returns `null` unless `AI_BASE_URL`, `AI_API_KEY` and `AI_MODEL` are all configured. Optional uses:

- fixed-schema intent classification after deterministic parsing misses
- gift ideas constrained to short JSON strings
- optional structuring of messy wishlist free text, with deterministic capture as the fallback
- vision descriptions for body-less photo wishes
- transcription for body-less voice-note wishes

The client uses OpenAI-compatible `/chat/completions` and `/audio/transcriptions` endpoints, hard timeouts, one retry, maximum token caps and internal cost-cap planning rates. Logs contain operation/model/latency/redacted metadata only, never keys or message content. Inbound media is fetched only from provider/operator-allowlisted HTTPS hosts, with manual redirect revalidation and a 5 MB cap.

## Security and privacy architecture

- Viewer tokens are keyed 128-bit pseudorandom secrets shown only in private host messages; only hashes are stored. Derivation from the unique game id lets onboarding retry safely without persisting raw tokens.
- Public live/dashboard responses pass through explicit public-safe view builders. Unknown code and wrong token share the same not-found behaviour.
- Admin unlock is rate-limited per hashed IP in durable `send_windows` (with per-instance memory fallback if the database is unavailable) and POSTs are origin-checked. Handles are masked before display; listings do not expose game codes.
- Security headers are applied in `proxy.ts` with a per-request CSP nonce. Routes that depend on the nonce are dynamically rendered.
- STOP suppression is keyed by salted hashes in `opt_outs` and checked both in the engine and the outbox flusher.
- Thirty-day retention is implemented by `run_retention`; all webhook, inbound and outbox operational rows older than thirty days are purged, including undelivered outbox rows.
- `DELETE ME` removes or anonymises personal rows after the sender leaves active games; opt-out hashes survive so a deleted STOPped number is not re-texted.

## Testing architecture

- `tests/harness/binding.ts` binds quality tests to the production path: `FakeDatabaseClient` -> `PostgresConversationStore` -> real conversation engine -> real webhook/job/outbox path -> fake provider. Only time is compressed.
- `lib/messaging/recorded-flow.test.ts` replays committed synthetic Twilio/Linq webhook fixtures through signature verification and the production engine; outbound HTTP is mocked and no network occurs.
- Playwright boots the real application against the fake database/provider and checks public routes, privacy, security headers and the Elf Workshop.
