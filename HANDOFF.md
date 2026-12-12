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
- Gift Scout `suggest(gameId, giverId)` and `findRealListings` now live in `lib/agents/giftscout/` (Luxor under `lib/agents/giftscout/luxor/`). Message copy is `formatGiftIdeasMessage`. This window did not edit `lib/ai/` or `lib/agents/interviewer/`.
- There is still no giver-only assignments helper. Gift Scout calls `assignments.listByGame` and keeps only that giver's `receiver_id`. It does not log pairs. W0: please add `assignments.receiverForGiver(gameId, giverId)` that returns only the receiver id.
- `lib/ai` still has no `structured()` helper. Gift Scout uses a labelled adapter in `lib/agents/giftscout/structured.ts` (OpenAI JSON, one retry). With no `OPENAI_API_KEY` or `OPENAI_MODEL`, ideas are MOCK (`is_mock=true`, `url=null`).
- `LUXOR_API_KEY` is in `.env.example` but not in `lib/config/env.ts` (W0). Gift Scout reads `process.env.LUXOR_API_KEY` itself. Please add it to the env schema and accept the `lx_` prefix.
- `@luxorai/sandbox` is not in `package.json` (root config is W0). Luxor loads it dynamically and, if the module is missing, returns the plain ideas with `url` null. Please add the dependency so the smoke script can open a real sandbox.
- README should name `lib/agents/giftscout/luxor/` as the Luxor proof path. W0 owns `README.md`, so this note is the pointer.

## W4

- Treasurer signatures are stubbed. Payments use minor units and lowercase three-letter currency codes; Linq payment requests are expected to use `usd` unless the labelled demo mode is used.

## W5

- `app/page.tsx` is only the W0 placeholder and is explicitly yours to replace.
- Folder placeholders exist for the web surfaces owned by W5.

## Deployment

Production URL: pending. Riyansh needs to connect this repository in Vercel and add the env names from `.env.example` through the Vercel UI. This session does not have Vercel authentication or a `VERCEL_TOKEN`.

GitHub Actions: currently blocked before the first step by the repository owner account's billing/spending limit, not by a code failure. Local `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass on this branch; Riyansh needs to unblock Actions billing for CI to run.

Supabase: `initial_schema` and `secure_santa_updated_at` were applied through the Supabase MCP connection. The project already contained tables and migrations for an unrelated app; W0 did not touch those. Santa tables are present with RLS enabled, local migration validation passed, and helper round-trip tests use labelled `MOCK` data. `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `DATABASE_URL` still need to be added to Devin/Vercel secret settings for the app runtime.
