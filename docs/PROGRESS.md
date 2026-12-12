# Implementation progress

## Baseline recorded

On a clean checkout of `main`/`public-v1` baseline before transformation:

- `pnpm lint` passed.
- `pnpm typecheck` passed.
- `pnpm test` passed: 432 tests in 59 files.
- Branch `public-v1` was created from `origin/main` at `5bb3c15`; `main` remains unchanged.

## Current gap checklist

- [ ] WS-A core domain/data migration and fake DB conditional helpers
- [ ] WS-B provider abstraction exact to final spec, fast-ack webhooks and job runner
- [ ] WS-C conversation engine, commands, simplified lifecycle, routing and copy
- [ ] WS-D web/privacy/security/admin/design surfaces
- [ ] WS-E regression/property/concurrency/rehearsal/e2e/CI gates
- [x] Existing workstream PR contents selectively integrated or superseded
- [ ] Repo cleanup and final docs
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
