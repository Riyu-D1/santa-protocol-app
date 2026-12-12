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
- Live view and dashboard reads (`b/w5-live`): landing still owns `app/globals.css`, `app/layout.tsx` and `tailwind.config.ts`, so `/live` and `/dashboard` set the DESIGN.md token names in `app/live/live.module.css` and load Doto, Geist and Geist Mono with `next/font` in those layouts only.
- Dependencies added for this slice: `motion`, `canvas-confetti`. Dev: `@playwright/test`, `@types/canvas-confetti`.
- `GET /api/join-info` returns `{ joinNumber, openGameCode, referral, mock, database }`. `?ref=` adds `referral: { gameName }` only. No player names, handles or pairs. Unknown ref or a database miss returns `referral: null` and the normal payload.
- `GET /api/dashboard/state?game=<code>` and `GET /api/dashboard/stream?game=<code>` return the masked public view. Code `MOCK` is a labelled fixture when that code is not in the database (`?moment=block|paid|reveal`). Referrals on that view are still real database counts, or 0 when the database is unavailable.
- Assignments are a count only until the game state is `REVEALED` or `CLOSED`.
- Nebius badge: `components/nebius/` and `GET /api/ai/telemetry` are not on main yet (W3 owns both). `/live` renders `LiveNebiusBadge` in `app/live/_components/` instead. It polls `GET /api/ai/telemetry` and, until that route exists, shows a labelled MOCK feed derived from activity replies (`MOCK | — ms | — tok/s`). Switch this to `<NebiusModelBadge />` from `components/nebius/` when W3 lands. Do not hardcode a model id or a tok/s figure.

## Deployment

Production URL: pending. Riyansh needs to connect this repository in Vercel and add the env names from `.env.example` through the Vercel UI. This session does not have Vercel authentication or a `VERCEL_TOKEN`.

GitHub Actions: currently blocked before the first step by the repository owner account's billing/spending limit, not by a code failure. Local `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass on this branch; Riyansh needs to unblock Actions billing for CI to run.

Supabase: `initial_schema` and `secure_santa_updated_at` were applied through the Supabase MCP connection. The project already contained tables and migrations for an unrelated app; W0 did not touch those. Santa tables are present with RLS enabled, local migration validation passed, and helper round-trip tests use labelled `MOCK` data. `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `DATABASE_URL` still need to be added to Devin/Vercel secret settings for the app runtime.
