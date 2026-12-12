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
- Gift Scout `suggest(gameId, giverId)` lives in `lib/agents/giftscout/`. Luxor moved to W6: this window does not own `lib/agents/giftscout/luxor/`. It calls `runGiftScoutInSandbox()` only if that export exists, and otherwise skips and leaves `url` null.
- There is still no giver-only assignments helper. Gift Scout calls `assignments.listByGame` and keeps only that giver's `receiver_id`. It does not log pairs. W0: please add `assignments.receiverForGiver(gameId, giverId)` that returns only the receiver id.
- `lib/ai.reply` is not implemented yet (another window owns `lib/ai/`, `app/api/ai/`, and `components/nebius/`). Gift Scout user-facing text uses a labelled adapter in `lib/agents/giftscout/reply.ts`: Nebius `NEBIUS_MODEL_ID` first, OpenAI only after a 4 second timeout. Telemetry is taken from the response usage and the measured latency. With no Nebius key, the bubble is the local MOCK list (`is_mock=true` on placeholder ideas, `url=null`).
- `NEBIUS_MODEL_ID` is in `.env.example` but not in `lib/config/env.ts` (W0). The adapter reads `process.env.NEBIUS_MODEL_ID` and `process.env.NEBIUS_API_KEY` directly. Please add `NEBIUS_MODEL_ID` to the env schema.
- README should name `lib/ai` and the live `NEBIUS_MODEL_ID` once `reply()` lands there. W0 owns `README.md`.

## W4

- Treasurer signatures are stubbed. Payments use minor units and lowercase three-letter currency codes; Linq payment requests are expected to use `usd` unless the labelled demo mode is used.

## W5

- `app/page.tsx` is only the W0 placeholder and is explicitly yours to replace.
- Folder placeholders exist for the web surfaces owned by W5.

## Deployment

Production URL: pending. Riyansh needs to connect this repository in Vercel and add the env names from `.env.example` through the Vercel UI. This session does not have Vercel authentication or a `VERCEL_TOKEN`.

GitHub Actions: currently blocked before the first step by the repository owner account's billing/spending limit, not by a code failure. Local `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass on this branch; Riyansh needs to unblock Actions billing for CI to run.

Supabase: `initial_schema` and `secure_santa_updated_at` were applied through the Supabase MCP connection. The project already contained tables and migrations for an unrelated app; W0 did not touch those. Santa tables are present with RLS enabled, local migration validation passed, and helper round-trip tests use labelled `MOCK` data. `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `DATABASE_URL` still need to be added to Devin/Vercel secret settings for the app runtime.
