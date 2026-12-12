# Santa Protocol

Secret Santa run entirely over text messages. No app install, no sign-up, no passwords.

One person texts **JOIN** to the Santa number and becomes the host. The host shares a six-character game code; guests text `JOIN <CODE>`. The host sets names, budget, date and exclusions by text, then commands the draw. Every giver receives their recipient privately, wishlist updates are forwarded only to the correct giver, and the game finishes after the exchange. The core loop works as plain text on SMS, RCS and iMessage; richer provider features are optional enhancements only.

## Stack

- Next.js App Router, React and strict TypeScript
- Supabase Postgres for domain state, durable inbox/outbox jobs and scheduled tasks
- Vendor-neutral messaging in `lib/messaging` (`linq`, `twilio`, `fake`, `console`)
- Optional OpenAI-compatible AI in `lib/ai`; the deterministic game loop does not require AI
- Vitest, fast-check and Playwright

## Quick start

```sh
pnpm install --frozen-lockfile
cp .env.example .env.local   # fill only local values; never commit real secrets
pnpm dev
```

For a no-cost local run use:

```sh
MESSAGING_PROVIDER=fake
PAYMENTS_MODE=none
FEATURE_POT_PAYMENTS=false
FEATURE_BUDGET_VOTE=false
```

The fake provider never sends real messages. `console` prints outbound messages for local development.

## Verification

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
pnpm rehearse
```

`pnpm verify` is the aggregate gate when present. Test claims in release documentation must come from commands actually run.

## Text commands

The authoritative command reference is [`docs/COMMANDS.md`](docs/COMMANDS.md). Essential commands:

- `JOIN`, `JOIN <CODE>`
- `NAME`, `WISH`, `WISHES`, `PLAYERS`, `STATUS`
- host-only `BUDGET`, `DATE`, `EXCLUDE`, `DRAW`, `REMIND`, `CANCEL`, `CLOSE`
- compliance: `HELP`, `STOP`, `START`/`UNSTOP`, `LEAVE`, `DELETE ME`

## Configuration

Every variable is documented in [`.env.example`](.env.example) without real values. Important groups:

| Variables | Purpose |
| --- | --- |
| `MESSAGING_PROVIDER` plus provider credentials | Select and configure Linq, Twilio, fake or console messaging |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` | Database access; service role is server-only |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | Optional OpenAI-compatible AI endpoint |
| `PHONE_ENC_KEY`, `PHONE_HASH_KEY`, `HANDLE_HASH_SALT` | Privacy protection and durable opt-out hashing |
| `NEXT_PUBLIC_JOIN_NUMBER`, `NEXT_PUBLIC_APP_URL` | Public join instructions and absolute links |
| `CRON_SECRET`, `ADMIN_TOKEN` | Protect job runner and operator admin |
| `FEATURE_POT_PAYMENTS`, `FEATURE_BUDGET_VOTE` | Experimental, default-off legacy features |

## Deployment and operations

- Deployment walkthrough: [`docs/DEPLOY.md`](docs/DEPLOY.md)
- Provider setup: [`docs/PROVIDERS.md`](docs/PROVIDERS.md)
- Migration plan and safety rules: [`docs/MIGRATION-PLAN.md`](docs/MIGRATION-PLAN.md)
- Human-only launch tasks: [`docs/HUMAN-TODO.md`](docs/HUMAN-TODO.md)

Do not run production migrations or use production provider credentials from a development/test automation session. Apply migrations through the human-controlled Supabase workflow and register real sender numbers/webhooks manually.

## Privacy and compliance

- People are texted only after they text the service first.
- The first message explains the programme and opt-out.
- `STOP` is a global opt-out across games and persists as a salted hash even after deletion.
- `DELETE ME` erases personal data after the sender leaves active games.
- Live boards require per-game viewer tokens and do not expose handles, player UUIDs, private message text, AI photo descriptions or pairs.
- Operational webhook/job rows and post-game personal content are retained only for the periods documented in [`docs/PRODUCT.md`](docs/PRODUCT.md).

## Project layout

- `app/` — public pages, operator admin, API routes and webhooks
- `lib/messaging/` — provider-neutral messaging interface and adapters
- `lib/engine/` — conversation routing and command engine (target architecture)
- `lib/game/` — game state transitions and domain rules
- `lib/db/` — database helpers and concurrency primitives
- `lib/agents/` — matchmaker, interviewer, gift ideas and legacy agent modules being integrated into the engine
- `supabase/migrations/` — append-only database migrations
- `tests/`, `scripts/` — regression, end-to-end, rehearsal and load tooling
- `docs/` — product, architecture, migration, provider, decision and launch documentation
