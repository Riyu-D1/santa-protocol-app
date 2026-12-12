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
- [ ] Existing workstream PR contents selectively integrated or superseded
- [ ] Repo cleanup and final docs
- [ ] `pnpm verify` green
- [ ] One draft PR `public-v1 -> main`

## Verification log

No final-gate verification has run yet. Claims above are baseline only.

## Measured results

No load or latency measurement has been accepted yet. Existing scaffolding measurements in unmerged PRs are not counted toward the final Definition of Done.
