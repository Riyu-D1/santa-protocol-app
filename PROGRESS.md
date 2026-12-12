# Public v1 progress

Canonical progress tracking moved to `docs/PROGRESS.md` under the final public-launch prompt.

- Created long-lived `public-v1` branch from `main`; `main` has not been modified and nothing has been merged.
- Completed Phase 0 audit in `AUDIT.md`.
- Started four independent workstream sessions for messaging adapters, reliability/state machine, privacy/compliance, and product/docs/quality. Their PRs target `public-v1`; no PR will be merged by Devin.

## Decisions

- The brief simultaneously requires small PRs into `public-v1` and forbids Devin from merging. Default: implement coherent integration work directly on `public-v1` where necessary, keep review PRs unmerged for human review, and record the conflict here rather than blocking.
- Existing hackathon state names will be mapped rather than blindly deleted until migrations and application code move together.
- `pg-boss` was the initial preferred durable queue direction; the reliability workstream evaluated it and chose a lightweight custom `jobs` table instead because pg-boss/graphile-worker require a long-running worker process that Vercel serverless does not have — see the reliability section below.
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

---

## Workstream: reliability / state machine (branch `devin/reliability-state-machine`, PR #39)

## Workstream: reliability / state machine (this branch: `devin/reliability-state-machine`)

### Done
- **Explicit game state machine** (`lib/game/state-machine.ts`): transition table with guards
  (forward-only main chain, `CANCELLED`/`EXPIRED` reachable only pre-lock, terminal states absorbing),
  compare-and-set writes keyed on the pre-state, one audit row per transition in `agent_events`
  (kind `state_transition`). All conductor state changes now route through it.
- **Durable job queue** (`lib/jobs/`, `lib/db/jobs.ts`, `jobs` table migration): Postgres-backed,
  at-least-once, idempotency-key dedupe on enqueue, CAS claim so exactly one runner executes a row,
  exponential backoff (30s → 15m cap), dead-letter after max attempts.
- **Auto-start stall fix**: joining the 3rd player enqueues a durable `game.autostart` job AND attempts
  inline as before. If the inline attempt fails, the queue retries with backoff; the cron sweep is only
  a backstop drainer. Regression test: provider down at join time → game recovers to POLLING via the
  queue with no manual tick.
- **Poll close**: immediate close on final vote already existed; added a `poll.close` job scheduled at
  `closes_at` when the poll is created, so the deadline is enforced by the queue rather than cron alone.
- **Webhook async + replay safety**: the route now verifies the signature, dedupes by event id, stores
  the raw payload on `webhook_events`, answers 200 fast and processes in Next.js `after()`. Stuck or
  failed events are reprocessed by `lib/linq/reaper.ts` (sweeper, 2-min staleness, 5-attempt cap).
- **Concurrency**: CAS updates everywhere a race mattered (game transitions, job claims, poll close).
  Two simultaneous poll-close attempts now lock the game exactly once (tested).
- **Outbox**: failures retry with exponential backoff instead of terminal `failed`; permanent provider
  rejections (4xx non-429) dead-letter immediately; even retryable errors dead-letter after 8 attempts;
  dead-letter events log a structured `alert=dead_letter` line. Existing per-provider rate limiting kept.
- **Matching**: minimum raised to 3 players (a 2-player draw is never secret); derangement with
  symmetric exclusions, deterministic seed and property tests already existed and still pass; added a
  re-draw fairness test (player leaving before lock is excluded from the draw).
- **Health endpoint** (`lib/health.ts` + route): checks database (real query), queue (drainable + dead
  letter counts in detail), provider config; 503 when any component fails.
- Tests: 466 passing including new suites for the state machine, job queue, backoff/dead-letter,
  reaper, stall recovery, close concurrency and re-draw fairness.

### Decisions (chosen autonomously, per the brief)
- **Queue choice: custom Postgres `jobs` table, not pg-boss/graphile-worker/Vercel Queues.** pg-boss and
  graphile-worker need a long-running worker process and this app deploys to Vercel serverless where none
  exists; Vercel Queues/Workflow is a paid platform dependency and the brief forbids signing up for paid
  services. The jobs table gives durability, retries and dead-lettering on infrastructure we already have.
  Jobs execute inline in the request that enqueues them (webhook `after()` drain) plus the cron sweep as
  backstop.
- **Compare-and-set updates instead of Postgres advisory locks.** CAS on the pre-state gives the same
  "exactly one winner" guarantee across serverless instances without needing `pg_advisory_lock` RPC
  plumbing, and it composes with idempotency keys downstream. `updateWhere` was added to the database
  client interface (optional, emulated for legacy in-memory test clients which are single-threaded).
- **Kept the existing state names** (`OPEN → POLLING → LOCKED → DRAWN → INTERVIEWING → COLLECTING →
  READY → REVEALED → CLOSED`) instead of the brief's example chain — the codebase, dashboard and live
  board already speak these states; renaming would collide with every other workstream. Added
  `CANCELLED`/`EXPIRED` as the brief requires.
- **Webhook processing via Next.js `after()`** rather than a separate queue worker: same serverless
  constraint. The stored payload + reaper covers the instance-dies-mid-processing window.
- **Migration `20261213000000_reliability.sql` is written but not applied anywhere** (per hard rule 6).
  The new columns are additive with defaults, so old rows backfill cleanly.

### Known gaps / needs human
- The migration must be applied to the real Supabase project by a human (or CI against a branch DB).
- `game.autostart`/`poll.close` job handlers use production Linq functions; there is no per-job
  dependency injection, which is fine in production but means tests drive them through module mocks.
- Dead-letter alerting is a structured log line only; wiring to Slack/PagerDuty needs an ops decision.
||||||| 5bb3c15
||||||| e1d9e8f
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

Historical note: the Phase 0 audit remains in `AUDIT.md`; product, architecture, migration and human-launch documentation now live in `docs/`.
