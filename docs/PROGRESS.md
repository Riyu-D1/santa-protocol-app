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

---

## Polish, docs and quality gates — PR #37 (`devin/1797115060-public-polish` → `public-v1`, unmerged)

### Done in that PR

- **Landing page polish** (existing palette): vendor-neutral tagline; sponsor "Powered by" section replaced with a real FAQ; hackathon footer copy removed; step/elf copy updated for the public flow; existing accessibility features verified intact.
- **`docs/COMMANDS.md`** — full host/player/privacy text-command reference in plain language.
- **`README.md`** rewritten for the public product; **`.env.example`** rewritten with every variable documented inline and clearly fake example values; **`docs/DEPLOY.md`** fresh Vercel + Supabase deploy guide including human legal registration (US A2P 10DLC, UK sender rules).
- **CI** — runs on `public-v1` pushes and all PRs; gates on lint, typecheck, test and build.
- **`tests/integration/`** — isolated in-memory fake messaging provider implementing the target interface, plus a scaffolding harness (imports no app code) and 12 passing end-to-end scenarios: full 5-player game, auto-start with no manual tick, stray JOIN, bad-code reply, STOP/START/DELETE ME mid-game, leave before/after lock, duplicate webhook delivery, concurrent joins, HELP.
- **`scripts/load-test.ts`** — 1,000 games × 5 players through the fake provider.

### Measured results (scaffolding harness only — NOT counted toward the final Definition of Done)

- 10,000 inbound events in 61 ms; latency p50 0.005 ms, p95 0.018 ms, p99 0.037 ms; **0 stuck games** out of 1,000. These measure the in-memory harness and must be re-recorded against the real webhook handler; the script prints which target it measured.

### Decisions in that PR

- Fake provider lives in `tests/integration/` because `lib/messaging` did not exist when it was written; the interface mirrors the brief so scenarios rewire unchanged.
- No edits to existing command handlers in `lib/` — that surface is owned by the conversation-engine workstream; the command-UX contribution is the documented contract in `docs/COMMANDS.md`.
- Footer omits /privacy, /terms, /how-it-works links until those routes land.

