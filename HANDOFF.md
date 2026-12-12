# HANDOFF

Append-only coordination log. Add new notes under the relevant section; do not rewrite another window's notes.

## Contracts

No open contract changes from W0 at scaffold time.

Shared UUID-table helpers exported from `lib/db/` have `create`, `createMany`, `getById`, `listByGame`, `countByGame` and `update`. Helpers accept an optional `DatabaseClient` as their last argument, which is how the labelled `MOCK` round-trip tests inject an in-memory client; production code should omit it and use the service-role client.

## W1

- `webhookEvents.claim()` inserts the webhook event first and returns `duplicate` when either `event_id` or `message_id` has already been claimed.
- `outbox.enqueue()` enforces unique `idempotency_key` and returns the existing row for repeats.
- `vercel.json` already schedules `/api/cron/tick` every 15 minutes with a Hobby-compatible Vercel schedule; the route itself belongs to W1.

## W2

- Matchmaker and Guardian signatures are stubbed in `lib/agents/matchmaker/` and `lib/guardian/`; replace the stubs in those owned folders.

## W3

- Interviewer, Gift Scout and AI signatures are stubbed against the shared types. Wish rows are represented by `WishProfile` in `lib/types/`.

## W4

- Treasurer signatures are stubbed. Payments use minor units and lowercase three-letter currency codes; Linq payment requests are expected to use `usd` unless the labelled demo mode is used.

## W5

- `app/page.tsx` is only the W0 placeholder and is explicitly yours to replace.
- Folder placeholders exist for the web surfaces owned by W5.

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
