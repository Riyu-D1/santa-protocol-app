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
