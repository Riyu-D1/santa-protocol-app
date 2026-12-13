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
- [x] WS-E regression/property/concurrency/rehearsal/e2e/CI gates (production-engine binding rewired and final verify passed)
- [x] Existing workstream PR contents selectively integrated or superseded
- [x] Repo cleanup and final docs
- [x] `pnpm verify` green
- [x] One draft PR `public-v1 -> main` (created as PR #41; recorded in docs/FINAL-REPORT.md)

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


## Final verification: 2026-12-13

The first release candidate at commit `3b8d13c test: make rehearsal byte deterministic` passed the complete local gate, after which the independent GUI pass found launch defects. The final product-code commit `03ee751 fix: harden public demo boards` then passed the complete gate again on the exact working tree:

- `pnpm lint` passed.
- `pnpm typecheck` passed.
- `pnpm test` passed: 759 passed, 1 skipped in 66 files (760 total).
- `pnpm build` passed with Next.js 16.5.0.
- `pnpm test:e2e` passed: 79 passed, 1 skipped across desktop and mobile projects (80 total). Covered security headers, legal/footer links, opt-in disclosure, no sponsor/tracking marks, unauthenticated and seeded privacy scans, viewer-token behaviour, invite/contact-card behaviour, persistent admin demo controls, public MOCK pair privacy, bot-gallery route/name clipping, and Elf Workshop rendering at both viewports.
- `pnpm rehearse` passed: 26/26 assertions; 62 fake-provider messages; `docs/REHEARSAL.md` regenerated. Two consecutive transcripts were byte-identical with SHA-256 `fee0dc31f5edc2f68432b39101427466204fa1cc0cd2504a30d1f88fae88e03b`.
- Scratch-Postgres migration smoke passed after the final migration set: 2/2 tests using `QUALITY_TEST_DATABASE_URL` against the disposable local Postgres 16 container.
- The aggregate command was exactly `pnpm verify` and completed green end to end.
- Post-push CI on `03ee751` passed all six PR checks: verify, e2e, migration-smoke, Vercel, Vercel Preview Comments and Devin Review.


## Independent GUI remediation: 2026-12-13

The independent GUI pass was not treated as proof by report alone. It found actionable defects, the orchestrator inspected and fixed them, automated regression coverage was added, and a second recorded pass verified the fixes:

- The public `/live/MOCK?moment=reveal` fixture exposed fake pair structure. The static demo now keeps `show_pairs` off even in its finished state; host-controlled pair display remains tested separately through an explicit opt-in fixture.
- Root Open Graph alt text still described the game as iMessage-only. It now says Secret Santa runs over text messages.
- The explicit local fake database was module-scoped, so Next.js development route graphs could lose writes across routes. It is now shared process-wide only for `DATABASE_CLIENT=fake`; Supabase remains normal shared infrastructure.
- The bot gallery still had five-agent assumptions/clipping. It now renders four agents, readable names, and a two-column unclipped mobile card layout. `/live/MOCK/bots` resolves as a no-live-data public demo gallery; `_dev` is only available with `DEMO_MODE=true`.
- Agent JPEGs carried generated-image metadata and were needlessly large in the contact card. They were recompressed/stripped; scans found no `grok`, `xai`, `c2pa`, EXIF, XMP or JUMBF metadata.
- Public dashboard feed/block/poll/payment/workshop rows used internal UUID-shaped database identifiers. They are now synthetic public keys, and `assertPublicSafe` fails closed if any UUID-shaped value reaches the payload.

Second-pass GUI evidence at `03ee751`: `/live/MOCK/bots` desktop and exact 390px mobile render four unclipped agents with no Treasurer/overflow; `/live/MOCK?moment=reveal` is a closed demo with no pairs; the reveal API has `revealed:false`, `pairs:null`, no player UUIDs and zero UUID-shaped identifiers; `_dev` still renders in local `DEMO_MODE`; browser console is clean. Real-device carrier behaviour remains a human task.

## D1 regression proof

The named regressions are in `tests/regression/` and run in the normal unit gate. The proof is based on inspected `origin/main` code paths plus assertions that are incompatible with those paths:

- **B1 — games stall after three players.** In `origin/main:lib/agents/conductor/index.ts`, `startPollingIfReady` created the native group and budget poll once `joined.length >= 3`, then moved the game to `POLLING`; `everyoneVoted` compared total votes with the current active player count. A player joining after that point was outside the already-created native group/poll yet still increased the active count needed to close it, so the poll/draw could stall. `tests/regression/b1-late-joiners.test.ts` now proves fourth/fifth/sixth joiners are full participants: they receive assignment DMs, exclusions still hold, and the game finishes.
- **B2 — stray games.** In `origin/main:lib/linq/processor.ts`, a sender with no existing context caused `handleZeroSignupJoin` for any non-STOP/LEAVE text, not merely bare `JOIN`; thus ordinary unrecognised text created games. `tests/regression/b2-stray-games.test.ts` now proves unrecognised no-context text receives throttled help, creates no game, coded unknown joins have no side effects, and only bare `JOIN` creates exactly one host game.
- **B3 — free text ignored/misclassified.** In `origin/main:lib/linq/processor.ts`, existing-DM free text was sent through `runInterviewerDm` before conductor handling, so phrases such as `go ahead` were treated as wishlist material instead of host draw intent. `tests/regression/b3-free-text.test.ts` now proves exact/fuzzy host draw phrases execute the draw through the command engine while plausible participant names are not swallowed as commands.

The regression files were written against the current production-path harness; the origin/main statements above are code-inspection evidence of why the old logic fails those assertions, not a claim that the new test suite was executed inside the old checkout.

## Final Definition-of-Done notes

- D2 is satisfied by `pnpm rehearse`: host + five guests, one STOP, late joiner refusal, exclusions, inferred-currency budget, post-draw wish forwarding and FINISHED, all with `MESSAGING_PROVIDER=fake`, no AI key and fake +1555 numbers only.
- D3 is satisfied by `lib/messaging/recorded-flow.test.ts`: the same complete flow runs through recorded Twilio form fixtures and recorded Linq webhook fixtures with injected fetch implementations and no network. The ESLint `no-restricted-imports` rule forbids adapter imports outside `lib/messaging`.
- D4 evidence is in route/concurrency tests: fast acknowledgement under two seconds with deferred processing, duplicate/parallel webhook safety, atomic outbox claims/idempotency, bounded job batches, and optimistic/transactional game transitions.
- D5 evidence is the seeded public-route scan in Playwright plus unit tests for public-safe dashboard payloads. No unauthenticated route returns handles, player UUIDs, private DM text, AI descriptions or pair data; public operational row keys are synthetic rather than internal UUIDs; `/api/join-info` does not disclose strangers' codes.
- D6 evidence covers HELP/STOP/START/LEAVE/DELETE ME, persistent salted-hash opt-outs, opt-in disclosure, privacy/terms links, retention migrations/job sweep, and removal of third-party tracking.
- D7 evidence covers required security headers, admin rate limit/origin checks, six-character ambiguous-free game codes, and hashed viewer tokens required for real live boards.
- D8 evidence is the desktop/mobile Playwright pass. The visual identity remains light paper/snow, ink, single Santa red accent, Doto/Geist/Geist Mono, and the warm procedural Elf Workshop with 2D/reduced-motion fallback. Sponsor marks are absent.
- D10 cleanup removed hackathon process/sponsor files, folded provider/contract material into docs, rewrote README/AGENTS/.env.example, and found no real secrets or real participant PII in the required docs.
- D12 was checked locally before release: `git diff origin/main main` is empty and no push to `main` was made.

GitHub Actions CI is configured for `public-v1`; final post-push status is recorded in `docs/FINAL-REPORT.md` rather than predicted here.
