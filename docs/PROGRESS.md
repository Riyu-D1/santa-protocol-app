# Implementation progress

## Baseline recorded

On a clean checkout of `main`/`public-v1` baseline before transformation:

- `pnpm lint` passed.
- `pnpm typecheck` passed.
- `pnpm test` passed: 432 tests in 59 files.
- Branch `public-v1` was created from `origin/main` at `5bb3c15`; `main` remains unchanged.

## Current gap checklist

- [x] WS-A core domain/data migration and fake DB conditional helpers
- [x] WS-B provider abstraction exact to final spec, fast-ack webhooks and job runner (legacy inbound bridge remains until WS-C registers the engine)
- [x] WS-C conversation engine, commands, simplified lifecycle, routing and copy
- [x] WS-D web/privacy/security/admin/design surfaces
- [x] WS-E regression/property/concurrency/rehearsal/e2e/CI gates (production-engine binding rewired; final full verify still pending)
- [x] Existing workstream PR contents selectively integrated or superseded
- [ ] Repo cleanup and final docs (started; hackathon files removed/consolidated, vendor/core cleanup still open)
- [ ] `pnpm verify` green
- [ ] One draft PR `public-v1 -> main`

## Verification log

2026-12-12 integration checkpoint after merging the four pre-existing implementation branches into `public-v1`:

- `pnpm lint` passed.
- `pnpm typecheck` passed.
- `pnpm test` passed: 547 tests in 76 files.

This is not a final Definition-of-Done pass: the final simplified lifecycle, exact provider interface, command engine, viewer-token privacy, security headers, cleanup and rehearsal gates are still open.

No final-gate verification has run yet. Claims above are integration checkpoints only.

## Measured results

No load or latency measurement has been accepted yet. Existing scaffolding measurements in unmerged PRs are not counted toward the final Definition of Done.

2026-12-12 WS-A/privacy/quality integration checkpoint:

- Merged `public-v1-ws-a-core` into `public-v1`; lint, typecheck and 549 tests passed after conflict resolution.
- Merged `public-v1-ws-privacy` into `public-v1`; lint, typecheck and 572 tests passed after opt-out schema alignment.
- Merged `public-v1-ws-e-quality` into `public-v1`; lint, typecheck and 623 tests passed (1 migration smoke test skipped locally without scratch Postgres).
- `pnpm rehearse` passes 25/25 assertions against the documented reference-engine binding; this is not yet evidence against the production engine and must be rewired after WS-B/WS-C land.
- `main` remains untouched.

2026-12-12 WS-D integration checkpoint:

- Merged `public-v1-ws-d-web` into `public-v1`; lint, typecheck and 623 tests passed (1 migration smoke test skipped locally without scratch Postgres).
- `pnpm build` passed after the merge.
- WS-D evidence reported 25/26 Playwright tests passing with 1 skip; orchestrator end-to-end verification remains part of the final gate.

2026-12-12 integration gap list after WS-A/privacy/WS-D/WS-E merges:

- WS-B messaging branch is still in flight: provider interface/adapters, fast-ack durable webhook intake, `/api/jobs/run`, outbox atomic claim/backoff/rate limiting, fixture tests.
- WS-C conversation-engine branch is still in flight: final command routing, multi-game semantics, OPEN -> DRAWN -> FINISHED behaviour, copy, deterministic core without AI.
- Quality harness still uses the documented reference-engine binding; after WS-B/WS-C merge it must be rewired to production engine/fake provider/FakeDatabaseClient before D1-D4 can be claimed.
- Legacy Nebius/OpenAI/Luxor code remains in core agent modules until WS-C integration and orchestrator cleanup; public sponsor surfaces and tracking endpoint have already been removed.
- Migration smoke requires a scratch Postgres server. A local Docker attempt in the orchestrator environment was rate-limited by Docker Hub, so SQL verification currently relies on the WS-A/WS-E child-session scratch-container reports plus CI.
- Final remaining gates: full `pnpm verify`, seeded public-route privacy scan, provider fixture rehearsals, repo cleanup/docs refresh, final report and one draft `public-v1 -> main` PR.

2026-12-13 orchestrator hardening checkpoint:

- Migration smoke CI passed after adding the exact pre-mapping state backup migration (`migrations: preserve exact pre-mapping states` run succeeded on GitHub Actions).
- `pnpm test` passed after removing obsolete pre-final integration scaffolding: 613 tests passed, 1 skipped in 81 files.
- `pnpm build` passed with the per-request CSP nonce implementation.
- `pnpm test:e2e` passed: 57 passed, 1 skipped across desktop/mobile, including the security-header and Elf Workshop specs. This is evidence that the stricter nonce CSP does not break the 3D scene, but still not a final `pnpm verify` pass.


2026-12-13 WS-B integration and seeded-privacy checkpoint:

- Merged `public-v1-ws-b-messaging` into `public-v1` after independent inspection; lint, typecheck and 637 tests passed (1 skipped) post-merge.
- `pnpm build` passed after the WS-B merge.
- `pnpm test:e2e` passed after the WS-B merge: 75 passed, 1 skipped across desktop/mobile, including the seeded privacy scan and Elf Workshop specs.
- Added the seeded fake-database public privacy fixture and scan: `/`, `/j/E2EABC`, tokenless/bad-token/valid-token `/live/E2EABC`, `/privacy`, `/terms` and dashboard APIs are checked for seeded handles, participant UUIDs, private DM text, AI descriptions and pair data. Valid-token live/API responses expose only public-safe data.
- Added migration `20261215101000_outbox_nullable_game.sql` so legally required HELP/STOP/DELETE ME replies can use the durable outbox without inventing a game row; legacy Linq flushing now skips those system-scoped rows.
- Remaining dependency: WS-C must register the real conversation engine; the current default inbound processor is explicitly a legacy Linq compatibility bridge and errors for other providers.


2026-12-13 WS-C production-runtime checkpoint:

- Merged the WS-C engine branch into `public-v1-ws-c-integration`, then completed the missing production integration directly after the WS-C child session stopped on org quota.
- Added migration `20261215102000_engine_runtime.sql`; locally applied every migration to a throwaway Postgres 16 database through the migration smoke harness: 2 tests passed with `QUALITY_TEST_DATABASE_URL` pointed at the scratch container.
- Added `PostgresConversationStore` and wired the real engine into fast-ack webhook continuation and `/api/jobs/run`; production no longer depends on the engine memory store.
- Rewired `tests/harness/binding.ts` away from reference implementations onto FakeDatabaseClient + PostgresConversationStore + real conversation engine + real webhook/job/outbox path + fake provider contract.
- `pnpm test:quality` passed: 51 passed, 1 skipped in 8 files, including B1/B2/B3 regressions, duplicate/parallel webhook concurrency, outbox idempotency and matchmaker properties.
- `pnpm rehearse` passed against the production-engine binding: 24/24 assertions, deterministic transcript regenerated in docs/REHEARSAL.md with fake +1555 numbers only.
- `pnpm test` passed: 978 passed, 1 skipped in 97 files.
- `pnpm test:e2e` passed: 75 passed, 1 skipped across desktop/mobile, including security headers, seeded public-route privacy scans and Elf Workshop rendering.
- The rehearsal exposed and fixed a real parser defect: names such as `Player0` were fuzzy-corrected into the PLAYERS command; digits are no longer fuzzy-corrected into command vocabulary.
- The compressed-time harness initially created artificial stale-claim recovery; crash recovery is disabled in compressed-time pump loops while the underlying webhook/outbox conditional-claim tests continue to exercise parallel runners.

## Folded WS-A/migration audit notes

The scratch-Postgres migration audit found and fixed four real pre-launch defects: the tightened `games.state` check conflicted with the legacy `DRAFT` default; `opt_outs` had duplicate re-enable columns; `suppression_list` duplicated `opt_outs`; and the two retention sweeps disagreed about retryable outbox rows and anonymisation format. The canonical implementation is now `run_retention`, with `privacy_retention_sweep` as a wrapper. The audit also verified trigger-name uniqueness, final `opt_outs` shape, terminal-game retention behaviour and repeat-run no-op behaviour on scratch Postgres. Vanilla Postgres requires Supabase's `anon`/`authenticated` roles for the privacy migration; CI and the quality harness mirror those roles because Supabase is the deployment target.

`PROGRESS.md` at repository root was folded into this file and removed so `docs/PROGRESS.md` is the single canonical progress log. The original audit report moved to `docs/BASELINE-AUDIT.md`.
