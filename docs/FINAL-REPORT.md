# Final report: public-v1 public launch rewrite

## Status

`public-v1` is a provider-neutral rewrite of Santa Protocol for public deployment. Hackathon `main` was not changed, pushed to, rebased or merged. This branch is intended for human review only; **do not merge before 20 December; the owner merges**.

## What changed

- Replaced sponsor/hackathon coupling with a vendor-neutral product shell and documentation for self-hosting.
- Reworked messaging around `lib/messaging`: one provider interface, Linq/Twilio/fake/console adapters, signed/verified webhooks, durable inbound jobs, durable outbox, atomic claims, retry backoff, provider/recipient rate limits and suppression.
- Rebuilt the conversation lifecycle as `OPEN -> DRAWN -> FINISHED` plus `CANCELLED`, with portable plain-text commands, deterministic parsing first and optional AI fallback only.
- Made draws/exclusions/post-draw wish forwarding private and reliable; assignments go only to the correct giver.
- Added compliance behaviour: HELP, STOP, START/UNSTOP, LEAVE, DELETE ME, durable salted-hash opt-outs, landing opt-in disclosure, privacy/terms, retention and erasure.
- Hardened public web privacy: real live boards require per-game viewer tokens stored hashed; public pages/APIs do not expose handles, player UUIDs, private text, AI descriptions or pairs.
- Preserved the light paper/snow + ink + Santa-red identity and procedural React Three Fiber Elf Workshop, including fallback/reduced-motion behaviour. Payment/pot theatrics are absent from the default product.
- Left payments/pots and budget voting as experimental legacy flags defaulting off; they do not block a draw or move money in the default product.
- Removed hackathon coordination/sponsor files and dead sponsor dependencies; folded operational material into normal docs.

## Architecture changes

See [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) for the authoritative description. In brief:

1. Provider webhooks verify signatures and write deduplicated `inbound_jobs` without processing on the response path.
2. `after()` and `/api/jobs/run` process bounded batches through the conversation engine.
3. The engine mutates Postgres through optimistic/transactional transitions and schedules durable tasks.
4. Outbound text passes Guardian, enters the durable outbox, is atomically claimed, sent through the configured provider, then marked sent/failed/suppressed with retry backoff.
5. Public live-board state is assembled only from fixed-category/count data behind a valid viewer token.
6. Retention deletes operational rows after 30 days and scrubs personal content 30 days after finish/cancel.

## Behaviour changes

The authoritative command reference is [`docs/COMMANDS.md`](COMMANDS.md). Important behavioural guarantees now covered by tests include:

- Bare `JOIN` creates at most one active hosted game; unrecognised no-context text never creates one.
- Unknown/finished/cancelled codes return the same not-found response with no side effects.
- DRAWN/FINISHED/CANCELLED joins are refused; LEFT players can rejoin only while OPEN.
- Multi-game routing uses most-recent interaction, exact codes and the one-time “Which game?” pending route.
- Host controls include budget/date/exclusions/kick/remind/draw/reopen/cancel/rename/close/show-pairs.
- STOP is distinct from LEAVE and suppresses all further sends; START restores participation if before draw.
- DELETE ME requires no active membership and erases personal data while preserving the opt-out tombstone hash.
- Rich groups/polls are progressive enhancements; portable fan-out text remains canonical.

## Migration steps for the human operator

1. Do not merge before 20 December.
2. Review [`docs/MIGRATION-PLAN.md`](MIGRATION-PLAN.md) and backup production Supabase.
3. Apply every new migration in `supabase/migrations/` in filename order to a scratch/branch database first, then production.
4. Set production environment variables from [`.env.example`](../.env.example); never reuse example values.
5. Configure the selected messaging provider webhook: `/api/webhooks/linq` or `/api/webhooks/twilio`.
6. Enable minute-level invocation of `/api/jobs/run` with `CRON_SECRET`.
7. Run real-device tests listed in [`docs/HUMAN-TODO.md`](HUMAN-TODO.md) before opening to traffic.

Rollback notes live in `supabase/rollback/`; the state-mapping down migration intentionally protects data where a safe automatic rollback is impossible.

## Test evidence

Commands actually run on the final product-code release candidate `03ee751 fix: harden public demo boards`:

| Gate | Result |
| --- | --- |
| `pnpm lint` | passed |
| `pnpm typecheck` | passed |
| `pnpm test` | 759 passed, 1 skipped in 66 files (760 total) |
| `pnpm build` | passed, Next.js 16.5.0 |
| `pnpm test:e2e` | 79 passed, 1 skipped across desktop/mobile (80 total) |
| `pnpm rehearse` | 26/26 assertions passed; 62 fake messages |
| aggregate `pnpm verify` | passed end to end on that exact working tree |
| migration smoke on scratch Postgres 16 | 2/2 passed |
| rehearsal determinism | two consecutive transcripts byte-identical; SHA-256 `fee0dc31f5edc2f68432b39101427466204fa1cc0cd2504a30d1f88fae88e03b` |

The complete evidence breakdown is in [`docs/PROGRESS.md`](PROGRESS.md). The deterministic transcript is [`docs/REHEARSAL.md`](REHEARSAL.md).

## Screenshot/visual evidence

No static screenshot is treated as product truth. Visual evidence is the desktop/mobile Playwright suite plus two independent recorded GUI passes in real Chromium. The first focused pass found real defects; they were fixed and the second pass at `03ee751` verified:

- `/live/MOCK/bots` renders the no-live-data four-agent gallery at desktop and an exact 390px mobile viewport; Matchmaker is fully visible in the two-column mobile card layout.
- `/live/MOCK?moment=reveal` remains a closed, clearly labelled demo board with no pair mapping or “gives to”.
- `/api/dashboard/state?game=MOCK&moment=reveal` returns `revealed:false` and `pairs:null`, with no player UUIDs or any UUID-shaped internal identifiers.
- Admin demo creation and outside-user toggles persist across routes/reloads in the explicit local fake database.
- The generated contact vCard is about 39 KB after avatar metadata stripping/recompression; served agent JPEGs contain no `grok`, `xai`, `c2pa`, EXIF, XMP or JUMBF metadata.
- The root Open Graph image serves as PNG and its alt text is provider-neutral.

The automated visual tests specifically assert no sponsor/tracking marks, no iMessage-only hero positioning, opt-in disclosure placement, public-safe live data, bot-gallery name clipping, admin persistence, and workshop operation at both viewports.

## Human launch tasks

The exact remaining operator-controlled tasks are maintained in [`docs/HUMAN-TODO.md`](HUMAN-TODO.md). Devin did not create accounts, spend money, use production secrets, send real texts or migrate production.

## CI status

CI is configured in `.github/workflows/ci.yml` for pushes to `public-v1` with verify, e2e and migration-smoke jobs. Final post-push GitHub Actions status is recorded below after the branch push.

- Post-push CI on product-code commit `03ee751`: all six checks passed (`verify`, `e2e`, `migration-smoke`, Vercel deployment, Vercel Preview Comments and Devin Review). The final docs-only commit's PR checks remain the authoritative current status.

## Main-freeze proof

Before release the orchestrator checked `git diff origin/main main`; it was empty, and both refs resolved to `5bb3c15f7a65ff198ba3582b8cb38c4f38482387`. No commit was created on `main`, no push to `main` was made, and the final PR is a draft only.
