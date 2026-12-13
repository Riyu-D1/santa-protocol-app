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

For a no-cost local run use `MESSAGING_PROVIDER=fake`. The fake provider never sends real messages. `console` prints redacted outbound messages for local development.

## Environment variables

[`.env.example`](.env.example) contains the complete list with fake example values only. Required groups depend on the provider:

| Variables | Required for | Purpose |
| --- | --- | --- |
| `MESSAGING_PROVIDER` | all deployments | `linq`, `twilio`, `fake` or `console`; required explicitly in production |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` | production database | Supabase API and Postgres access; service key is server-only |
| `NEXT_PUBLIC_APP_URL` | production | Absolute public URL used in invite/viewer links |
| `NEXT_PUBLIC_JOIN_NUMBER` | real texting | Public number people text; leave as a fake/test value until a real line exists |
| `NEXT_PUBLIC_CONTACT_EMAIL` | compliance | Contact shown in HELP, privacy and terms |
| `PHONE_ENC_KEY`, `HANDLE_HASH_SALT`, `VIEWER_TOKEN_SALT` | privacy | Encryption/hashing secrets; use different long random values |
| `CRON_SECRET` | scheduler | Bearer secret for `/api/jobs/run` |
| `ADMIN_TOKEN` | operator admin | Token for `/admin` |
| `FEATURE_POT_PAYMENTS`, `FEATURE_BUDGET_VOTE` | experimental legacy flags | Keep `false` for the default product |
| `LINQ_API_KEY`, `LINQ_API_BASE`, `LINQ_FROM_NUMBER`, `LINQ_WEBHOOK_SECRET` | Linq | Linq API, sender and webhook verification |
| `LINQ_FROM_NUMBERS` | optional Linq pool | Comma-separated sender pool; sticky per game |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Twilio | Twilio API and sender |
| `TWILIO_FROM_NUMBERS` | optional Twilio pools | Sender/fan-out pools |
| `TWILIO_WEBHOOK_AUTH_TOKEN`, `TWILIO_WEBHOOK_URL` | optional Twilio | Signature override and exact public webhook URL if proxied |
| `FAKE_FROM_NUMBER`, `FAKE_WEBHOOK_SECRET`, `FAKE_NATIVE_GROUPS` | fake provider tests | Local fake behaviour; fake HTTP stays off in production unless explicitly enabled |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_VISION_MODEL`, `AI_TRANSCRIBE_MODEL` | optional AI | OpenAI-compatible endpoint and model names |
| `AI_COST_CAP_PER_GAME_CENTS`, `AI_INPUT_COST_PER_1K_CENTS`, `AI_OUTPUT_COST_PER_1K_CENTS`, `AI_TRANSCRIBE_COST_PER_MINUTE_CENTS` | optional AI budget controls | Internal cost-cap planning rates |
| `AI_MEDIA_ALLOWED_HOSTS` | optional AI media | Extra comma-separated HTTPS inbound-media hosts |
| `DATABASE_CLIENT=fake` | local/e2e only | In-memory database; never use in production |

## Supabase setup

1. Create a Supabase project manually.
2. Copy the project URL, anon key, service-role key and Postgres connection string into deployment secrets.
3. Apply migrations in filename order:

   ```sh
   supabase link --project-ref <project-ref>
   supabase db push
   ```

   Test them first on a branch or scratch project. Rollback notes are in `supabase/rollback/` and [`docs/MIGRATION-PLAN.md`](docs/MIGRATION-PLAN.md).

## Vercel deployment

1. Import the repository as a normal Next.js project.
2. Set the environment variables above. Use `MESSAGING_PROVIDER=fake` for the first deployment if you want a safe smoke test with no real texts.
3. Deploy and check `/`, `/privacy`, `/terms` and `/api/health`.
4. Keep `DEMO_MODE=false` unless deliberately operating the labelled admin demo controls.

Detailed deployment steps are in [`docs/DEPLOY.md`](docs/DEPLOY.md).

## Scheduler

`/api/jobs/run` sweeps inbound jobs, outbound retries, nudges, auto-finish work and retention. `vercel.json` configures a once-daily 06:00 UTC backstop because Hobby deployments reject minute-level cron during deployment. Production texting needs a minute-level external scheduler or a Vercel plan that supports it; point the scheduler at:

```sh
curl -H "Authorization: Bearer $CRON_SECRET" https://<your-host>/api/jobs/run
```

The GitHub ticker is only a backstop and must be pointed at the correct deployment before use.

## Provider setup

### Fake

Use for local development, tests and `pnpm rehearse`. It performs no network sends.

### Console

Use for local development only. It prints redacted outbound messages to stdout.

### Linq

1. Create the account and line manually.
2. Set `LINQ_API_KEY`, `LINQ_FROM_NUMBER`, `LINQ_WEBHOOK_SECRET` and `NEXT_PUBLIC_JOIN_NUMBER`.
3. Register inbound webhooks as `https://<your-host>/api/webhooks/linq`. `/api/linq/webhook` remains only as a temporary alias for an already registered URL.
4. Respect provider constraints: participants must text first, first chat messages must not use links/effects, rate limits apply, and webhook deliveries are at-least-once.

### Twilio

1. Create the account and number manually; complete sender registration such as US A2P 10DLC where required.
2. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` and `NEXT_PUBLIC_JOIN_NUMBER`.
3. Register inbound messages at `https://<your-host>/api/webhooks/twilio`.
4. If a proxy changes the public URL, set `TWILIO_WEBHOOK_URL` exactly as configured in Twilio because it is part of signature validation.
5. Twilio SMS has no native multi-party groups or polls; broadcasts use portable fan-out direct texts.

Provider details are in [`docs/PROVIDERS.md`](docs/PROVIDERS.md).

## Compliance checklist before real traffic

- [ ] People text the service first; the product does not cold-text participants.
- [ ] The landing JOIN control shows the opt-in disclosure and links to `/privacy` and `/terms`.
- [ ] `HELP` returns the programme name, msg&data-rates warning, STOP instruction and contact email.
- [ ] `STOP`/`START` are tested on a controlled number.
- [ ] `DELETE ME` is tested after `LEAVE`.
- [ ] Real sender registration is complete for the destination countries.
- [ ] Retention is running through `/api/jobs/run`.
- [ ] `NEXT_PUBLIC_CONTACT_EMAIL` is a real operator contact.
- [ ] Test the full game on real iPhone and Android devices with controlled numbers.

## Verification

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
pnpm rehearse
pnpm verify
```

`pnpm verify` is the aggregate release gate. Test claims in release documentation must come from commands actually run.

## Text commands

The authoritative command reference is [`docs/COMMANDS.md`](docs/COMMANDS.md). Essential commands:

- `JOIN`, `JOIN <CODE>`
- `NAME`, `WISH`, `WISHES`/`MY LIST`, `PLAYERS`, `STATUS`
- host-only `BUDGET`, `DATE`, `EXCLUDE`, `INCLUDE`, `KICK`, `REMIND`, `DRAW`, `REOPEN`, `CANCEL`, `RENAME GAME`, `CLOSE`, `SHOW PAIRS`
- compliance: `HELP`, `STOP`, `START`/`UNSTOP`, `LEAVE`, `DELETE ME`

## Privacy and compliance

- `STOP` is a global opt-out across games and persists as a salted hash even after deletion.
- `DELETE ME` erases personal data after the sender leaves active games.
- Live boards require per-game viewer tokens and do not expose handles, player UUIDs, private message text, AI photo descriptions or pairs before the host explicitly reveals finished pairs.
- Operational webhook/job rows and post-game personal content are retained only for the periods documented in [`docs/PRODUCT.md`](docs/PRODUCT.md).

## Project layout

- `app/` — public pages, operator admin, API routes and webhooks
- `lib/messaging/` — provider-neutral messaging interface, outbox, jobs and adapters
- `lib/engine/` — conversation routing, command engine, copy and lifecycle orchestration
- `lib/game/` — state transitions and domain helpers
- `lib/db/` — database helpers and concurrency primitives
- `lib/agents/` — matchmaker, interviewer, gift ideas and production assembly modules
- `lib/ai/` — optional vendor-neutral OpenAI-compatible client
- `supabase/migrations/` — append-only database migrations
- `tests/`, `scripts/` — regression, end-to-end, rehearsal and load tooling
- `docs/` — product, architecture, migration, provider, decision and launch documentation
