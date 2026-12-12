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
- Admin (`b/w5-admin`) keeps its own tokens in `app/admin/admin.module.css` under the DESIGN.md names (`--red`, `--red-deep`, `--snow`, `--paper`, `--ink`, `--night`, `--night-card`, `--night-line`, `--grey`, `--grey-light`, `--line`, `--ok`). `tailwind.config.ts` still has no `--grey`, `--grey-light`, or Doto/Geist tokens. Landing owns that file, so admin did not edit it. Fonts are loaded with `next/font/google` in `app/admin/layout.tsx`.
- `POST /api/demo/start` needs `Authorization: Bearer <ADMIN_TOKEN>` (or `x-admin-token`) and `DEMO_MODE=true`. Body `{ "name"?: string }` creates an `is_demo` game in `OPEN` with currency `usd`.
- Admin calls Part A in process. `POST /api/demo/leak` is mounted (W2) and is invoked directly; the result is labelled `MOCK` and the flash shows only the verdict and rule id, never the leak text. `POST /api/demo/advance` is still not mounted. Until it is, `app/admin/part-a.ts` uses a labelled `STUB` that moves one demo game forward by one state. Both calls send `{ gameId, code }` and the bearer token when they go over HTTP.
- Marking payments paid is `MOCK`: while `DEMO_MODE=true`, requested rows on `is_demo` games are updated to `succeeded`. No money moves.
- Outside-user and referral counts use `lib/db` helpers only. There is no single helper for `is_outside_user`, so admin lists every game state and then each game's players. A count helper would be a W0 follow-up. Referral counts are games with `referred_by_game_id` set, plus distinct source games. Both show 0 when the database has none.
- The Nebius badge in `prompts/B/W5.md` belongs on `/live`. This admin slice does not render it.

## Deployment

Production URL: pending. Riyansh needs to connect this repository in Vercel and add the env names from `.env.example` through the Vercel UI. This session does not have Vercel authentication or a `VERCEL_TOKEN`.

GitHub Actions: currently blocked before the first step by the repository owner account's billing/spending limit, not by a code failure. Local `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass on this branch; Riyansh needs to unblock Actions billing for CI to run.

Supabase: `initial_schema` and `secure_santa_updated_at` were applied through the Supabase MCP connection. The project already contained tables and migrations for an unrelated app; W0 did not touch those. Santa tables are present with RLS enabled, local migration validation passed, and helper round-trip tests use labelled `MOCK` data. `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `DATABASE_URL` still need to be added to Devin/Vercel secret settings for the app runtime.
