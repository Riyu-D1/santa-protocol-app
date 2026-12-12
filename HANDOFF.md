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

## W2

- Matchmaker and Guardian signatures are stubbed in `lib/agents/matchmaker/` and `lib/guardian/`; replace the stubs in those owned folders.

## W3

- Interviewer, Gift Scout and AI signatures are stubbed against the shared types. Wish rows are represented by `WishProfile` in `lib/types/`.
- Interviewer lives in `lib/agents/interviewer/`. Gift Scout, `lib/ai/`, `app/api/ai/` and `components/nebius/` were left untouched. Luxor stays with W6.
- `lib/ai` has no `reply()` yet. Labelled adapter: `lib/agents/interviewer/reply-adapter.ts`. Interviewer DM text calls Nebius `NEBIUS_MODEL_ID` first (4s timeout, `max_tokens` 120), then OpenAI, and records telemetry from the completion usage. When `lib/ai.reply` exists and does not throw `NotImplemented`, that function is used instead. Please add `NEBIUS_MODEL_ID` to `lib/config/env.ts` (W0); the adapter reads `process.env` until then, and treats `NEBIUS_TEXT_MODEL` as a deprecated alias.
- `startInterview` returns `OutboundIntent[]` and `handleDm` returns `{ profile, intents }` so W1 can pass them to `outbound.send()` once. CONTRACTS still says void / `WishProfile`. No Linq calls. The labelled stub is `lib/agents/interviewer/outbound-stub.ts`.
- `handleDm` does not receive a Linq message id, so `wishes.raw_ref` stays null. `startInterview` throws `InterviewerError` code `MISSING_DM_CHAT` when `players.dm_chat_id` is null.

## W4

- Treasurer signatures are stubbed. Payments use minor units and lowercase three-letter currency codes; Linq payment requests are expected to use `usd` unless the labelled demo mode is used.

## W5

- `app/page.tsx` is only the W0 placeholder and is explicitly yours to replace.
- Folder placeholders exist for the web surfaces owned by W5.

## Deployment

Production URL: pending. Riyansh needs to connect this repository in Vercel and add the env names from `.env.example` through the Vercel UI. This session does not have Vercel authentication or a `VERCEL_TOKEN`.

GitHub Actions: currently blocked before the first step by the repository owner account's billing/spending limit, not by a code failure. Local `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass on this branch; Riyansh needs to unblock Actions billing for CI to run.

Supabase: `initial_schema` and `secure_santa_updated_at` were applied through the Supabase MCP connection. The project already contained tables and migrations for an unrelated app; W0 did not touch those. Santa tables are present with RLS enabled, local migration validation passed, and helper round-trip tests use labelled `MOCK` data. `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `DATABASE_URL` still need to be added to Devin/Vercel secret settings for the app runtime.
