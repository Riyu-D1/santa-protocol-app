# HANDOFF

Append-only coordination log. Add new notes under the relevant section; do not rewrite another window's notes.

## Contracts

No open contract changes from W0 at scaffold time.

Shared UUID-table helpers exported from `lib/db/` have `create`, `createMany`, `getById`, `listByGame`, `countByGame` and `update`. Helpers accept an optional `DatabaseClient` as their last argument, which is how the labelled `MOCK` round-trip tests inject an in-memory client; production code should omit it and use the service-role client.

- W3 Interviewer clarification: callers receive outbound intents from `startInterview` / `handleDm` instead of the agent sending. Not a schema change. See the W3 note below.

## W1

- `webhookEvents.claim()` inserts the webhook event first and returns `duplicate` when either `event_id` or `message_id` has already been claimed.
- `outbox.enqueue()` enforces unique `idempotency_key` and returns the existing row for repeats.
- `vercel.json` already schedules `/api/cron/tick` every 15 minutes with a Hobby-compatible Vercel schedule; the route itself belongs to W1.
- Referral JOIN format for W5: when the landing page has `?ref=<ref_code>`, prefill the SMS body as `JOIN <CODE> <ref_code>`. W1 parses that optional second token and stores `referred_by_game_id` when both games are valid.
- Linq OpenAPI verification: the server root is `https://api.linqapp.com/api/partner` and paths include `/v3`; W1 normalises a configured base either with or without the trailing `/v3` to avoid `/v3/v3` calls.
- W1 integration after W3/W4 merged: Conductor/Processor construct the real Interviewer with a `deliver` callback that passes each returned intent to `outbound.send()` once, and call Treasurer with the current database client, outbound sender and Conductor notifier. `POST /api/demo/advance` is now mounted, superseding the earlier W5 stub note. `lib/ai.reply` is present, so Conductor generated replies use it; the W1 mock fallback only remains for a `NotImplemented` stub during isolated development.

## W2

- Matchmaker and Guardian signatures are stubbed in `lib/agents/matchmaker/` and `lib/guardian/`; replace the stubs in those owned folders.

## W3

- Interviewer, Gift Scout and AI signatures are stubbed against the shared types. Wish rows are represented by `WishProfile` in `lib/types/`.
- Interviewer lives in `lib/agents/interviewer/`. Gift Scout, `lib/ai/`, `app/api/ai/` and `components/nebius/` were left untouched. Luxor stays with W6.
- `lib/ai` has no `reply()` yet. Labelled adapter: `lib/agents/interviewer/reply-adapter.ts`. Interviewer DM text calls Nebius `NEBIUS_MODEL_ID` first (4s timeout, `max_tokens` 120), then OpenAI, and records telemetry from the completion usage. When `lib/ai.reply` exists and does not throw `NotImplemented`, that function is used instead. Please add `NEBIUS_MODEL_ID` to `lib/config/env.ts` (W0); the adapter reads `process.env` until then, and treats `NEBIUS_TEXT_MODEL` as a deprecated alias.
- `startInterview` returns `OutboundIntent[]` and `handleDm` returns `{ profile, intents }` so W1 can pass them to `outbound.send()` once. CONTRACTS still says void / `WishProfile`. No Linq calls. The labelled stub is `lib/agents/interviewer/outbound-stub.ts`.
- `handleDm` does not receive a Linq message id, so `wishes.raw_ref` stays null. `startInterview` throws `InterviewerError` code `MISSING_DM_CHAT` when `players.dm_chat_id` is null.
- Gift Scout `suggest(gameId, giverId)` lives in `lib/agents/giftscout/`. Luxor moved to W6: this window does not own `lib/agents/giftscout/luxor/`. It calls `runGiftScoutInSandbox()` only if that export exists, and otherwise skips and leaves `url` null.
- There is still no giver-only assignments helper. Gift Scout calls `assignments.listByGame` and keeps only that giver's `receiver_id`. It does not log pairs. W0: please add `assignments.receiverForGiver(gameId, giverId)` that returns only the receiver id.
- `lib/ai.reply` is not implemented yet (another window owns `lib/ai/`, `app/api/ai/`, and `components/nebius/`). Gift Scout user-facing text uses a labelled adapter in `lib/agents/giftscout/reply.ts`: Nebius `NEBIUS_MODEL_ID` first, OpenAI only after a 4 second timeout. Telemetry is taken from the response usage and the measured latency. With no Nebius key, the bubble is the local MOCK list (`is_mock=true` on placeholder ideas, `url=null`).
- `NEBIUS_MODEL_ID` is in `.env.example` but not in `lib/config/env.ts` (W0). The adapter reads `process.env.NEBIUS_MODEL_ID` and `process.env.NEBIUS_API_KEY` directly. Please add `NEBIUS_MODEL_ID` to the env schema.
- README should name `lib/ai` and the live `NEBIUS_MODEL_ID` once `reply()` lands there. W0 owns `README.md`.

### lib/ai hot path (b/w3-ai)

- `lib/ai` now implements `describeImage`, `transcribe`, `structured`, `reply` and `lastTelemetry`. Luxor (old W3 step 3b) is not in this PR; it moved to W6.
- `reply({ system, messages, maxTokens? })` calls Nebius `NEBIUS_MODEL_ID` first with a 4 second timeout and `max_tokens` 120 (capped at 256). OpenAI `OPENAI_MODEL` runs only if Nebius times out or errors. Telemetry (`provider`, `model`, `latencyMs`, `tokensPerSec`, `promptTokens`, `completionTokens`, `at`) is computed from that response's usage and the measured wall time, then stored in process memory (newest first, max 50). It is not written to `agent_runs`.
- `GET /api/ai/telemetry` returns that store. `<NebiusModelBadge />` lives in `components/nebius/` for W5 to place on `/live`. Visible text is `model-id | latency ms | tok/s`, plus "open model on Nebius" (or "OpenAI fallback").
- `lib/config/env.ts` does not list `NEBIUS_MODEL_ID` yet (W0). `reply()` reads `NEBIUS_MODEL_ID` from the environment, with `NEBIUS_TEXT_MODEL` as the deprecated alias. Please add `NEBIUS_MODEL_ID` to the env schema so `requireEnv` can see it.
- Root `package.json` gained `openai` (runtime) and `tsx` (dev, for `pnpm exec tsx lib/ai/scripts/smoke-vision.ts`). W0 owns that file; the SDK is required for Nebius.
- README section "AI replies (`lib/ai`)" names `lib/ai` and `NEBIUS_MODEL_ID`. No catalogue model id is committed: APIS.md says retired ids are a disqualifier, and this environment has no Nebius key, so the live id stays in env.
- Live Nebius smoke was not run here. `NEBIUS_API_KEY`, `NEBIUS_MODEL_ID` and `NEBIUS_VISION_MODEL` are unset. The fallback path is covered by a MOCK timeout test.

## W4

- Treasurer signatures are stubbed. Payments use minor units and lowercase three-letter currency codes; Linq payment requests are expected to use `usd` unless the labelled demo mode is used.

## W5

- `app/page.tsx` is only the W0 placeholder and is explicitly yours to replace.
- Folder placeholders exist for the web surfaces owned by W5.
- Live view and dashboard reads (`b/w5-live`): landing still owns `app/globals.css`, `app/layout.tsx` and `tailwind.config.ts`, so `/live` and `/dashboard` set the DESIGN.md token names in `app/live/live.module.css` and load Doto, Geist and Geist Mono with `next/font` in those layouts only.
- Dependencies added for this slice: `motion`, `canvas-confetti`. Dev: `@playwright/test`, `@types/canvas-confetti`.
- `GET /api/join-info` returns `{ joinNumber, openGameCode, referral, mock, database }`. `?ref=` adds `referral: { gameName }` only. No player names, handles or pairs. Unknown ref or a database miss returns `referral: null` and the normal payload.
- `GET /api/dashboard/state?game=<code>` and `GET /api/dashboard/stream?game=<code>` return the masked public view. Code `MOCK` is a labelled fixture when that code is not in the database (`?moment=block|paid|reveal`). Referrals on that view are still real database counts, or 0 when the database is unavailable.
- Assignments are a count only until the game state is `REVEALED` or `CLOSED`.
- Nebius badge: `components/nebius/` and `GET /api/ai/telemetry` are not on main yet (W3 owns both). `/live` renders `LiveNebiusBadge` in `app/live/_components/` instead. It polls `GET /api/ai/telemetry` and, until that route exists, shows a labelled MOCK feed derived from activity replies (`MOCK | — ms | — tok/s`). Switch this to `<NebiusModelBadge />` from `components/nebius/` when W3 lands. Do not hardcode a model id or a tok/s figure.
- Admin (`b/w5-admin`) keeps its own tokens in `app/admin/admin.module.css` under the DESIGN.md names (`--red`, `--red-deep`, `--snow`, `--paper`, `--ink`, `--night`, `--night-card`, `--night-line`, `--grey`, `--grey-light`, `--line`, `--ok`). `tailwind.config.ts` still has no `--grey`, `--grey-light`, or Doto/Geist tokens. Landing owns that file, so admin did not edit it. Fonts are loaded with `next/font/google` in `app/admin/layout.tsx`.
- `POST /api/demo/start` needs `Authorization: Bearer <ADMIN_TOKEN>` (or `x-admin-token`) and `DEMO_MODE=true`. Body `{ "name"?: string }` creates an `is_demo` game in `OPEN` with currency `usd`.
- Admin calls Part A in process. `POST /api/demo/leak` is mounted (W2) and is invoked directly; the result is labelled `MOCK` and the flash shows only the verdict and rule id, never the leak text. `POST /api/demo/advance` is still not mounted. Until it is, `app/admin/part-a.ts` uses a labelled `STUB` that moves one demo game forward by one state. Both calls send `{ gameId, code }` and the bearer token when they go over HTTP.
- Marking payments paid is `MOCK`: while `DEMO_MODE=true`, requested rows on `is_demo` games are updated to `succeeded`. No money moves.
- Outside-user and referral counts use `lib/db` helpers only. There is no single helper for `is_outside_user`, so admin lists every game state and then each game's players. A count helper would be a W0 follow-up. Referral counts are games with `referred_by_game_id` set, plus distinct source games. Both show 0 when the database has none.
- The Nebius badge in `prompts/B/W5.md` belongs on `/live`. This admin slice does not render it.
- Landing (`b/w5-landing`) replaces that placeholder. Shared tokens and fonts are in `app/globals.css`, `tailwind.config.ts` and `app/layout.tsx`: Doto, Geist, Geist Mono. Dark dashboard colours are `night`, `night-card`, `night-line`, `grey-light` and `ok`. Add `theme-night` on a dashboard shell for `color-scheme: dark`.
- Live game and player counts call `count` on `games` and `players`. A failed or unconfigured read shows `0` plus the label `Unread`, so the page does not invent a total. The sms body uses the newest `OPEN` game code. With no open game the body is `JOIN`.
- `sms:` shape, shared by the pill and the QR: `sms:<E.164>?&body=<urlencoded JOIN [code]>`. Android reads `?body=`; iOS reads `&body=`; `?&body=` is the one-link compromise. Not verified on a physical iPhone or Android in this session.
- The join number is `NEXT_PUBLIC_JOIN_NUMBER` only, masked on screen. It is not read from the join-info route.
- Share hook: `/?ref=<ref_code>` calls `GET /api/join-info?ref=`. Show the line only for JSON `{ "found": true, "gameName": "<game name>" }` (`game.name` is also accepted when `found` is true). A missing route, non-JSON body, or `found: false` keeps the normal landing and does not echo the ref. This window did not add `app/api/join-info/route.ts` (another W5 window owns that folder). `app/api/join-info/index.ts` is not a route, so the lookup 404s until `route.ts` exists.
- The phone on the landing page is an illustrated thread labelled `MOCK`. It is not a live chat and it names no pairs.
- OG image is `app/opengraph-image.tsx` (dark card, Doto wordmark). The face file is `app/(site)/fonts/Doto-500.ttf` under the SIL Open Font License (`app/(site)/fonts/OFL.txt`).

## Deployment

Production URL: pending. Riyansh needs to connect this repository in Vercel and add the env names from `.env.example` through the Vercel UI. This session does not have Vercel authentication or a `VERCEL_TOKEN`.

GitHub Actions: currently blocked before the first step by the repository owner account's billing/spending limit, not by a code failure. Local `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass on this branch; Riyansh needs to unblock Actions billing for CI to run.

Supabase: `initial_schema` and `secure_santa_updated_at` were applied through the Supabase MCP connection. The project already contained tables and migrations for an unrelated app; W0 did not touch those. Santa tables are present with RLS enabled, local migration validation passed, and helper round-trip tests use labelled `MOCK` data. `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `DATABASE_URL` still need to be added to Devin/Vercel secret settings for the app runtime.

## Contracts (W4, 12 Dec)

No new env name. Demo payments use the existing `DEMO_MODE` flag.

`payments` has no `is_mock` column. Demo rows set `linq_payment_request_id` to `MOCK:<gameId>:<playerId>` and leave `checkout_url` null. UI-facing JSON from W4 uses `label: "MOCK"` and `money_moved: false`. W5 should treat that prefix the same way and not draw those rows as Apple Pay.

Optional `games.rules_json.per_player_cap_minor` (non-negative integer, minor units) caps each pot share. If the key is absent, the cap is `budget_minor`. The sum of shares never exceeds `budget_minor`.

W1 can call `onPaymentSucceeded`, `onPaymentCanceled`, `onPaymentExpired`, or `onPaymentStatus`. Payload is `{game_id, player_id, payment_id}` where `payment_id` is our uuid or the Linq request id. Terminal states do not move again. When every non-LEFT player has a succeeded pot row, Treasurer calls Conductor `handleEvent({type: "game.ready_to_reveal", game_id})`. A zero share is stored as `succeeded` with `amount_minor` 0 and is not a Linq charge.

`POST /api/payments/demo-mark-paid` is the admin action (not listed in CONTRACTS section 7). It requires `ADMIN_TOKEN` or `CRON_SECRET`, `DEMO_MODE=true`, and a MOCK row. It refuses any real Linq payment id.

## W4 (12 Dec, on upstream e3dade8)

- `requestPot` creates one pot row per player who has not LEFT, sends one short DM, then an `agentpay` card (or a link part if that send is blocked). Real `POST /v3/payment_requests` runs only for `usd` shares of at least 50 when demo mode is off. `game.is_demo` also forces the labelled path.
- `POST /api/payments/webhook-reconcile` re-fetches `GET /v3/payment_requests/{id}` for real rows and does not call Linq for MOCK rows.
- Reminder idempotency key: `game:<id>:treasurer:pot-reminder:<playerId>`. One reminder per process; W1's outbox dedupes the same key after restart. `card_message_id` stores the card message, the link message, or the demo text message.
- Outbound still goes through `outbound.send()`. Until W1 implements it, `lib/agents/treasurer/stubs.ts` queues one local result per idempotency key and logs `STUB`. Conductor `handleEvent` is called the same way and logged `STUB` while it still throws `NotImplemented`.
- Agentcard is not in this change. Stripe via Linq was not available in this session, so the demo path is what runs without `LINQ_API_KEY` and `DEMO_MODE=true`. No card numbers are stored.

## Contracts (W11, 12 Dec)

No schema or env changes. Two public routes are added for the invite slice: `/j/[code]`, which validates a game code before showing the one-tap JOIN page, and `GET /api/contact.vcf`, which returns the Santa vCard. Neither route exposes player names, handles, assignments or pairs.

## W11

- `lib/linq/invite.ts` exports pure link helpers (`inviteUrl`, `contactCardUrl`, the join SMS href builder and code normalisation) for a later outbound-integration branch. This branch deliberately does not wire them into outbound messages.
- `/j/MOCK` is a labelled fixture only when `DEMO_MODE=true` and no real `MOCK` game is found, so Playwright can render the join page without database secrets. Real codes still require database validation; a database failure renders an explicit unavailable state rather than inventing a game.
- The SMS href keeps the existing `sms:<E.164>?&body=<urlencoded>` compromise: Android reads `?body=` and iOS reads `&body=`. It still needs verification on physical demo phones.
- `/j/[code]` offers the JOIN action only while the game is `OPEN` or `POLLING`; `LOCKED` and later states show that joining is closed. This is presentation-layer protection only: W1's `handleJoin` still accepts a manually typed coded JOIN after lock and should enforce the same state gate server-side.
- The contact-card link is rendered only when a valid Santa line is configured, matching the `/api/contact.vcf` fallback order (`LINQ_FROM_NUMBER`, then `NEXT_PUBLIC_JOIN_NUMBER`). The automatic Messages open is best-effort and the visible button remains the reliable path on physical phones.

## Upgrade: landing/onboarding workstream

- Browser title duplication (`Live · Santa Protocol · Santa Protocol`) comes from `app/live/layout.tsx` setting `title: "Live · Santa Protocol"` while the root template appends `· Santa Protocol`. Owned by the live-board workstream: change it to `title: "Live"` (or use `title.absolute`).
- The `/live` telemetry badge shows empty `— ms` / `— tok/s` states and the referral counters show decorative dotted zeros when there is no data. Both live in `app/live`/`components/nebius`, outside landing/onboarding ownership; the owning workstream should render an explicit "no data yet" or hide the badge when empty.
