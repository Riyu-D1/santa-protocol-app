# Public v1 progress

## Done

- Created long-lived `public-v1` branch from `main`; `main` has not been modified and nothing has been merged.
- Completed Phase 0 audit in `AUDIT.md`.
- Started four independent workstream sessions for messaging adapters, reliability/state machine, privacy/compliance, and product/docs/quality. Their PRs target `public-v1`; no PR will be merged by Devin.

## Decisions

- The brief simultaneously requires small PRs into `public-v1` and forbids Devin from merging. Default: implement coherent integration work directly on `public-v1` where necessary, keep review PRs unmerged for human review, and record the conflict here rather than blocking.
- Existing hackathon state names will be mapped rather than blindly deleted until migrations and application code move together.
- `pg-boss` is the preferred durable queue direction because the project already uses Supabase Postgres and it can run as a worker library without another paid service. Final justification pending implementation.
- Payment mode `none` should mean players self-report bought status only; no payment requests, checkout links, or money movement should run.

## In progress

- Removing sponsor/hackathon coupling and defining provider-neutral messaging/AI interfaces.
- Implementing reliable state transitions, compliance commands, tests, deployment docs and measurement gates.

## Needs human

- Paid/provider accounts and keys: production messaging provider registration and credentials, AI key, optional Stripe keys.
- Legal review of `/privacy`, `/terms`, and texting consent flow.
- Create the new Vercel and Supabase projects and run migrations there.
- US A2P 10DLC or applicable UK/international sender registration and sender-number procurement.
- Merge review PRs and ultimately merge `public-v1` after the hackathon judging freeze.

## Acceptance evidence

Not yet complete.

## Messaging-provider workstream — 2026-12-12

### Done
- Added provider-neutral messaging interface in `lib/messaging/provider.ts` covering direct sends, group creation/sending, polls, webhook verification and normalized inbound parsing.
- Added adapters for Linq, Twilio and fake providers. Production Linq API use is now behind `lib/messaging/linq.ts`; existing `lib/linq` modules adapt their legacy injected test clients for backwards compatibility.
- Added `MESSAGING_PROVIDER` selection (`linq` default, `twilio`, `fake`) and a provider-neutral webhook at `/api/messaging/webhook`.
- Added deterministic sticky sender-number selection per game. Pool variables are comma-separated; single-number variables remain supported.
- Added Twilio SMS/MMS support, including fan-out groups and numbered-text poll fallback.
- Added fan-out group relaying for normalized group inbound events, with `[Santa · CODE] Name: …` prefixes and sender echo suppression.
- Added fake in-memory provider, optional HTTP mirror via `FAKE_MESSAGING_INBOX_URL`, and local inbox inspection/clearing at `/api/messaging/fake-inbox` when `MESSAGING_PROVIDER=fake`.
- Documented all new environment variables in `.env.example`.
- Added unit/integration coverage for provider selection, sticky pools, Linq adaptation, Twilio parsing/signature/fan-out, fake parsing/inbox, webhook dedupe and end-to-end fan-out relay delivery.

### Decisions
- `linq` remains the default when `MESSAGING_PROVIDER` is unset so the current hackathon behavior is preserved unless deliberately switched.
- Sticky assignment is a deterministic hash of `game.id` rather than a database column. This avoids a schema migration in this workstream and is stable while the pool composition is stable. Changing a pool can reassign later direct sends for existing games.
- Linq uses `LINQ_FROM_NUMBER` for native group creation because Linq inbound-first consent is line-specific; multi-number Linq pools are rejected unless a future join flow can assign the same line before players text it. Direct replies use the existing Linq chat id because the Linq API does not need a `from` for messages in an existing chat.
- Twilio direct messages use `TWILIO_FROM_NUMBER(S)`. Inbound fan-out attribution needs dedicated `TWILIO_GROUP_FROM_NUMBERS`: the chosen group number becomes the group thread identity. If simultaneous games collide on one number, replies from someone in multiple colliding games are dropped rather than leaked across games; size the pool for expected concurrency. Without that dedicated pool, outbound fan-out still works but inbound replies cannot be reliably distinguished as group replies versus direct messages.
- SMS fan-out is inherently one-way threading plus application relay. Replies sent to a dedicated group number are treated as group messages; replies to the direct sender number remain direct messages.
- The fake provider is process-local by design. Its HTTP inbox is for local development and tests, not multi-instance serverless state.
- Numbered-text poll fallback sends a normal numbered SMS because SMS has no native poll object.

### Left / known gaps
- Numeric replies to fallback SMS polls are not yet converted into poll votes. Doing that safely needs per-player vote persistence/idempotency in the data model, which is outside this messaging-only branch.
- Twilio webhook verification depends on the public webhook URL matching the URL Twilio signed exactly, including query string and trailing-slash normalization.
- Fan-out group identity requires enough dedicated group numbers for concurrent games if strict one-game-per-number isolation is required; hash collisions otherwise share a thread identity.
- Production provider registration, sender-number provisioning and US A2P 10DLC/UK sender compliance remain human launch tasks.

### Verification
- `pnpm typecheck` passed.
- `pnpm lint` passed.
- `pnpm test` passed: 455 tests across 66 files.
- `pnpm build` passed.
