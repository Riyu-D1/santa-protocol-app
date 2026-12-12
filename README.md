# Santa Protocol

Secret Santa run entirely over text messages. No app, no sign-up, no passwords.

One person (the host) texts **JOIN** to the Santa number and gets a 4-letter game code. Everyone else scans a QR code or taps a link and texts `JOIN <CODE>`. Once three or more people are in, the group picks a budget by poll, names are drawn privately, and everyone gets gift ideas and gentle reminders up to the exchange date. A live board at `/live/<CODE>` shows progress — never the pairs.

## Stack

- Next.js (App Router) + TypeScript, deployed on Vercel
- Supabase Postgres (tables: games, players, outbox, messages, polls, assignments, exclusions, gift_ideas, payments, webhook_events, agent_events)
- Pluggable messaging providers behind `lib/messaging` (`linq`, `twilio`, `fake` — selected with `MESSAGING_PROVIDER`)
- Pluggable AI behind `lib/ai` — any OpenAI-compatible endpoint (`AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL`); every AI feature has a non-AI fallback

## Quick start

```sh
pnpm install
cp .env.example .env.local   # fill in values; never commit real secrets
pnpm dev
```

Useful checks:

```sh
pnpm lint         # eslint
pnpm typecheck    # tsc --noEmit
pnpm test         # vitest unit + integration tests
pnpm build        # production build
```

For local development without any real phone number, set `MESSAGING_PROVIDER=fake` — inbound texts can be injected through the fake provider's local inbox and nothing ever leaves your machine. See `docs/DEPLOY.md` for a full fresh deployment walkthrough.

## How people use it

The full text-command reference for hosts and players lives in [`docs/COMMANDS.md`](docs/COMMANDS.md). In short:

- `JOIN` — start a new game (you become the host)
- `JOIN ABCD` — join the game with code ABCD
- `START`, `STATUS`, `REMIND`, `CANCEL` — host controls
- `WISHLIST …`, `ASK …` — player commands during the game
- `STOP` / `START` / `HELP` / `DELETE ME` — privacy and consent, honoured on every provider

## Configuration

Every environment variable is documented in [`.env.example`](.env.example) with a clearly fake example value. Highlights:

| Variable | Purpose |
| --- | --- |
| `MESSAGING_PROVIDER` | `linq`, `twilio` or `fake` (default for local dev) |
| `AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL` | Any OpenAI-compatible endpoint; AI is optional and always has a fallback |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Database (service role is server-side only) |
| `PAYMENTS_MODE` | `none` (default — nobody handles money) or `stripe` (off unless keys are set) |
| `CRON_SECRET` | Protects the sweep endpoint |

## Testing

- `pnpm test` — unit tests (state machine, matching, keyword handling, provider parsing) plus integration tests that run a whole game through the isolated fake messaging provider in `tests/integration/`
- `pnpm tsx scripts/load-test.ts` — simulates 1,000 games of 5 players through the fake provider and reports webhook latency percentiles and stuck-game count

## Deploying

[`docs/DEPLOY.md`](docs/DEPLOY.md) has the exact steps for a fresh Vercel + Supabase project, including every env var and the provider registration a human must do (US A2P 10DLC or UK sender rules). You never need paid services to develop or test: the `fake` provider and the `none` payments mode cover the full game loop.

## Privacy and safety

- We only ever text people who texted us first. Nobody can add another person's number.
- The first message to anyone says who we are and how to stop (`Reply STOP to opt out`).
- Phone numbers are stored hashed/encrypted; only the last 4 digits are ever shown.
- `DELETE ME` erases a person's data; personal data is purged 60 days after the exchange date.

## Project layout

- `app/` — routes: landing page, `/live/[code]` board, API webhooks and cron
- `lib/messaging/` — provider interface and adapters (`linq`, `twilio`, `fake`)
- `lib/ai/` — OpenAI-compatible AI client with fallbacks
- `lib/agents/` — game logic per role (conductor, matchmaker, gift scout, …)
- `supabase/migrations/` — database migrations (apply to a branch or local DB, never straight to production)
- `tests/` — vitest integration scaffolding; `scripts/` — rehearsal and load-test tooling
- `PROGRESS.md` — running log of the public-v1 transformation: what's done, decisions, and what needs a human
