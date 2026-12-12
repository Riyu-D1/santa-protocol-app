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

# Workstream: trust / safety / legal / privacy

Delivered in PR #38 (into `public-v1`).

## Done

- **Keyword handling** (`lib/trust/keywords.ts`): STOP, STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT → opt out; START/UNSTOP → opt back in; HELP; DELETE ME / DELETE MY DATA. Whole-message matching only, so prose and compound commands are never swallowed.
- **Global suppression list** (`lib/trust/suppression.ts`, migration `20261213000000_trust_safety.sql`): keyed HMAC hashes only, never raw numbers. Wired into inbound processing (`lib/linq/processor.ts`) before any game logic — suppressed numbers get total silence until START — and enforced outbound at queue time AND delivery time in `lib/linq/outbound` (guardian rule `T1`).
- **First-message disclosure**: the two first-touch messages (`welcome`, `zeroSignupWelcome` in `lib/agents/conductor/copy.ts`) state who we are plus STOP/HELP, inside the house 160-char / 2-sentence copy rules.
- **Phone crypto** (`lib/trust/phone-crypto.ts`): AES-256-GCM encrypt/decrypt, keyed HMAC `hashPhone` for lookups (email handles hash as full lowercase form — no collisions), `last4` display helper. Keys from `PHONE_ENC_KEY` / `PHONE_HASH_KEY` (scrypt-derived, memoised); production refuses the public dev fallback. Migration adds `players.handle_hash` / `players.handle_last4`.
- **DELETE ME**: erases first (players tombstoned `deleted:<hash>:<id>`, wishes scrubbed per-player, gift ideas and message bodies overwritten), then confirms via the system text path; failure produces a retry message, never a false confirmation. Plus `POST /api/privacy/delete` (ADMIN_TOKEN) for written/DSAR requests.
- **Purge job** (`purgeExpiredPersonalData`): runs on the cron tick; pages all games by created_at cursor; scrubs personal data 60 days after the exchange date (90 after creation when undated); wishes scrubbed before tombstones so interrupted sweeps resume correctly; queued outbox rows are cancelled, not just overwritten; games that hit a read cap are never marked purged. Idempotent via `games.purged_at`.
- **Moderation & rate limiting** (`lib/trust/moderation.ts`): conservative pattern filter on group relays; 30 msg/min per-phone sliding window backed by `rate_limit_events`.
- **Pages**: `/privacy`, `/terms`, `/how-it-works` — plain English, UK GDPR + US-friendly, each marked draft-needs-legal-review.
- **Supabase RLS review**: default-deny posture (RLS enabled, zero policies, service-role-only access) confirmed correct; new tables follow it; notes in migration comments.
- **Tests**: trust test files + webhook-level tests for HELP, DELETE ME, suppression silence, delivery-time suppression, repeat deletion. Full suite green, typecheck/lint/build green.

## Decisions

- **CANCEL is an opt-out keyword** per US carrier convention — the host game-cancellation command must be compound (e.g. "CANCEL GAME").
- **STOP confirms once**, then silence. **START** is the only way back in.
- **The deletion endpoint requires ADMIN_TOKEN** — end users self-serve via DELETE ME, which is self-authenticating.
- **Suppression/rate-limit stores fail open with a log** on DB faults so the game loop never wedges; enforcement correctness is test-covered.
- **DM suppression enforcement is exact; group enforcement is indirect** (opted-out players are LEFT). Fan-out provider adapters must filter suppressed recipients per-recipient — noted in HANDOFF.md.
- **Raw `players.handle` remains during the transition**; full encrypted-at-rest migration is a documented follow-up once recipient resolution moves to hashes.
- **Compact disclosure in first messages** (160-char house limit); the full carrier disclosure lives in `/terms`.
- **Moderation is conservative pattern-matching**; upgrade path is an AI moderation endpoint behind an env flag.

## Needs human

- Legal review of `/privacy`, `/terms` (marked draft in a comment on each page).
- Set real `PHONE_ENC_KEY` / `PHONE_HASH_KEY` in production env before launch.
- US A2P 10DLC / UK sender registration may fix exact disclosure wording; re-check first-message copy then.
