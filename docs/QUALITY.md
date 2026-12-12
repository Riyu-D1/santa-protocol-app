# Quality harness — architecture, status and integration requirements

Owned by WS-E. Everything quality-related lives in `tests/`, `scripts/`,
`.github/workflows/ci.yml`, `vitest.config.ts` and this document.

## What exists today and what it proves

The harness is built behind small ports (`tests/harness/ports.ts`) so it is
executable and green **now**, while WS-A/WS-B/WS-C land the real engine,
messaging and database layers. Today the ports are bound to in-memory
reference implementations (`tests/harness/reference-*.ts`) that encode the
behavioural contract of the final spec (docs/PRODUCT.md sections 2.1–2.3).
One exception: the matchmaker property tests exercise the real production
`lib/agents/matchmaker` directly and are not reference-backed.

Honest status: a green run today proves the harness is self-consistent and
that the reference behaviour matches the spec. It does **not** yet prove the
production engine complies — that is precisely what the rewiring below is
for, and it is the core integration requirement of this workstream.

| Suite | File(s) | Target |
| --- | --- | --- |
| B1 regression | `tests/regression/b1-late-joiners.test.ts` | late joiners are full participants; draw covers everyone exactly once; post-draw joins refused |
| B2 regression | `tests/regression/b2-stray-games.test.ts` | no stray games from bare JOIN/unknown text/empty Android bodies; STOP is global; unknown/finished codes have no side effects |
| B3 regression | `tests/regression/b3-free-text.test.ts` | draw aliases trigger for host, refused for guests, never misfire on "nope not yet" or "drawbridge"; free text never becomes a wishlist entry |
| Concurrency | `tests/concurrency/duplicate-webhook.test.ts` | same event 3x parallel and 2x sequential → processed exactly once; duplicate draws can't double-draw |
| Concurrency | `tests/concurrency/parallel-webhooks.test.ts` | 10 parallel events one game → serial-equivalent state; racing draws → exactly one winner; join/draw race → no torn state |
| Concurrency | `tests/concurrency/outbox-idempotency.test.ts` | 5 parallel flushers never send a key twice; enqueue dedupe; mid-stream enqueues; retry caps at 8 attempts |
| Property | `tests/properties/matchmaker.property.test.ts` | fast-check over the REAL matchmaker: no self-draw, bijection, exclusions both directions, seed determinism, impossible sets rejected, min size 3 |
| Rehearsal | `scripts/rehearse.ts` → `docs/REHEARSAL.md` | full 6-player game: STOP, refused late joiner, wishlist forwarding after draw, CLOSE → FINISHED; 24 assertions (counted programmatically by the script) |
| E2E spec | `tests/e2e/public-pages.spec.ts` | security headers, legal pages, landing compliance, public-route privacy scan, viewer-token gates, 404 hygiene |
| Migration smoke | `tests/migration/smoke.test.ts` | all migrations apply in filename order to a throwaway database created per-run on a scratch Postgres server (Supabase roles mirrored, documented in-file); database dropped afterwards; loud self-skip when no scratch server is reachable or CREATEDB is unavailable |

## Integration requirement: rewiring to the real engine

The **only** file to change is `tests/harness/binding.ts`. No test body changes.

1. `createEngine` — construct the real engine (`lib/engine/`, WS-C) over the
   WS-B fake messaging provider (`createFakeMessagingProvider`) and the WS-A
   in-memory `FakeDatabaseClient`. Wrap it in an adapter satisfying
   `EnginePort`: `handleInbound` maps to the engine's inbound-message entry
   point; the snapshot readers map to FakeDatabaseClient reads. Delete
   `tests/harness/reference-engine.ts` only after every suite is green
   against the real adapter.
2. `createIntake` — route events through the real webhook processing path:
   normalised `InboundEvent`s as produced by the fake provider's
   `verifyWebhook`, claimed in `webhook_events` and processed by the job
   runner. The duplicate/parallel tests then prove the real dedupe and
   per-game serialisation (advisory lock or version-CAS) rather than the
   reference queue. Note the reference intake serialises globally; the real
   implementation must serialise per game — the tests don't care, but the
   job-runner design does.
3. `createOutbox` — bind to `lib/messaging/outbox` (WS-B) over
   FakeDatabaseClient. The idempotency suite then proves the atomic
   conditional-update claim. The reference outbox models the spec'd
   semantics (enqueue dedupe, atomic claim, backoff, 8-attempt cap); the
   real one must match them.
4. `scripts/rehearse.ts` — no code change beyond the binding. After rewiring
   it runs the full game against the real engine with
   `MESSAGING_PROVIDER=fake` and no AI key (spec D2). The transcript in
   `docs/REHEARSAL.md` must be regenerated and reviewed as part of the final
   PR evidence.
5. E2E gaps — delete entries from `KNOWN_GAPS` in
   `tests/e2e/integration-gate.ts` as WS-D and WS-B surfaces merge. DoD state:
   `KNOWN_GAPS` empty, every assertion hard, nothing skipped.

## Integration requirements on other workstreams

These are the interfaces the harness expects; deviations must be flagged in
HANDOFF/PR review:

- **WS-A**: `FakeDatabaseClient` must honour unique constraints and
  conditional updates, or the concurrency tests cannot bind to it.
  Migrations must apply cleanly in filename order to empty Postgres — the
  migration smoke suite enforces this in CI (service container) and locally
  when `QUALITY_TEST_DATABASE_URL` is set.
- **WS-B**: the fake provider needs deterministic synchronous-send semantics
  (no timers) or the engine adapter must flush jobs explicitly. Webhook
  intake must expose a way to process one event synchronously in tests.
  Outbox claim must be a single conditional update (`UPDATE ... WHERE
  status='queued'`), not read-then-write.
- **WS-C**: the engine must not import provider adapters directly (spec D3 —
  the ESLint `no-restricted-imports` rule is the orchestrator's to add, per
  the final prompt; the harness does not own eslint config but will bind
  through the provider interface only).
- **WS-D**: gap ids in `tests/e2e/integration-gate.ts` enumerate exactly what
  the e2e suite expects; each maps to a spec section.

## Known limitations

- Regression-proof against origin/main (spec D1) cannot complete until
  rewiring: the named regression tests fail against the old logic by
  construction (no poll gate exists in the port model; old logic has no
  intent handling at all) but that demonstration is only meaningful once the
  tests execute the real engine.
- The reference engine implements a subset of commands (enough for the
  spec'd test surface). It is documentation, not a product.
- `pnpm test:e2e` builds and boots the real Next app. Gated assertions skip
  while gaps are open; ungated ones are hard today.
- Migration smoke needs a reachable scratch Postgres with CREATEDB; without
  one it skips loudly, and applying migrations stays a human task.

## Verified evidence (what has actually run, not aspirations)

- Migration smoke ran against a real postgres:16 container on 2026-12-12:
  every file in supabase/migrations/ applied cleanly in filename order to a
  fresh throwaway database. One genuine integration finding surfaced:
  migrations assume the Supabase role set (anon, authenticated,
  service_role, ...) which vanilla Postgres lacks — the harness mirrors
  those roles on the scratch server and documents that in-file.
- `pnpm rehearse` is byte-for-byte deterministic across runs (world seeded
  with 20261225; verified by identical sha256 of docs/REHEARSAL.md over two
  consecutive runs). Assertions are counted programmatically — 24/24 at the
  time of writing; the transcript footer always prints the real count.

## Relationship to tests/integration/

`tests/integration/` (merged from another workstream's scaffolding) is a
SECOND in-memory harness modelling a poll-based game flow
(OPEN/GROUPED/POLLING/LOCKED/MATCHED/DONE). It is not part of this quality
harness: its states predate the final-spec lifecycle (OPEN -> DRAWN ->
FINISHED with the budget poll behind a default-off flag). When WS-C lands,
whichever model the real engine implements decides its fate: if the poll
flow ships behind FEATURE_BUDGET_VOTE, `tests/integration/` should be
rewired or retired; the spec-targeted harness in tests/regression,
tests/concurrency and scripts/rehearse.ts is the authoritative one for the
Definition of Done. Flagged here so the duplication is deliberate, not
accidental.
