# PROGRESS — public-v1 transformation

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
