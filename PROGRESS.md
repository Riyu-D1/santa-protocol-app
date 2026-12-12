# Public v1 progress

## Done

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

---

# Workstream: trust / safety / legal / privacy

## Done (this workstream)

- **Keyword handling** (`lib/trust/keywords.ts`): STOP, STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT → opt out; START/UNSTOP → opt back in; HELP; DELETE ME / DELETE MY DATA. Whole-message matching only, so prose and compound commands are never swallowed.
- **Global suppression list** (`lib/trust/suppression.ts`, migration `20261213000000_trust_safety.sql`): keyed HMAC hashes only, never raw numbers. Wired into inbound processing (`lib/linq/processor.ts`) before any game logic, and enforced on outbound DMs in `lib/linq/outbound` — a DM to a suppressed number is blocked with guardian event rule `T1` and never enters the outbox.
- **First-message disclosure**: the two first-touch messages (`welcome`, `zeroSignupWelcome` in `lib/agents/conductor/copy.ts`) now state who we are plus STOP/HELP, inside the house 160-char / 2-sentence copy rules.
- **Phone crypto design + implementation** (`lib/trust/phone-crypto.ts`): AES-256-GCM encryption with random IV (`encryptPhone`/`decryptPhone`), keyed HMAC-SHA256 hashing (`hashPhone`) for lookups, `last4` display helper. Keys from `PHONE_ENC_KEY` / `PHONE_HASH_KEY` (scrypt-derived; documented in `.env.example`). Migration adds `players.handle_hash` / `players.handle_last4` columns.
- **DELETE ME**: text command handled globally in the processor — confirmation first, then `erasePersonalDataByPhone` scrubs players (handle → `deleted:<hash>` tombstone, name, chat id), wishes, and inbound message bodies across every game, writes a `deletion_requests` audit row, and suppresses the number. Plus `POST /api/privacy/delete` (ADMIN_TOKEN-protected) for written/DSAR requests.
- **Purge job** (`purgeExpiredPersonalData` in `lib/trust/delete.ts`): runs on the cron tick; scrubs personal data 60 days after the exchange date (90 days after creation when no date), tombstones players, overwrites message bodies, marks `games.purged_at`. Idempotent.
- **Moderation & rate limiting** (`lib/trust/moderation.ts`): pattern-based abuse filter (hate speech, self-harm abuse, link spam, length cap) applied to group messages before relay; per-phone sliding-window rate limit (30 msg/min) backed by the `rate_limit_events` table, enforced in the processor.
- **Pages**: `/privacy`, `/terms`, `/how-it-works` — plain English, UK GDPR + US-friendly, each marked draft-needs-legal-review, sharing `components/legal-page.tsx`.
- **Supabase RLS review**: the initial migration already enables RLS on every table with zero policies (default-deny for anon/authenticated; service-role-only access). New tables follow the same pattern; review notes are in the migration file comments.
- **Tests**: 4 new trust test files (keywords, phone crypto, moderation+rate limit, suppression/erase/purge/inbound flows) plus webhook-level tests for HELP, DELETE ME, and outbound suppression blocking. `pnpm test` 468 passing, typecheck/lint/build green.

## Decisions (this workstream)

- **CANCEL is an opt-out keyword**, per US carrier convention — the host game-cancellation command must be a compound (e.g. "CANCEL GAME"), which the whole-message matcher ignores.
- **STOP confirms once.** One final confirmation text after opt-out is carrier-standard and explicitly permitted; after that, silence.
- **The deletion endpoint requires ADMIN_TOKEN.** An unauthenticated endpoint would let anyone erase someone else's data; end users self-serve via the DELETE ME text command, which is self-authenticating (it comes from their own number).
- **Suppression/rate-limit stores fail open with a log** if the tables are missing or the DB hiccups, so a database fault never wedges the game loop. Enforcement correctness is covered by tests against the real schema.
- **DM suppression enforcement is exact; group enforcement is indirect** — iMessage group delivery is provider-side fanout, so opted-out players are protected by being marked LEFT (excluded from recipient resolution). When the SMS fan-out provider adapter lands (another workstream), it must filter suppressed recipients per-recipient — noted for HANDOFF.
- **Raw player handles remain in `players.handle` during the transition** because providers need them to send. The hash/last4 columns exist for new writes; full encrypted-at-rest storage (with raw column dropped) is a follow-up once recipient resolution moves to hashes.
- **A suppressed number that texts JOIN again stays silent** until they text START — matching carrier opt-in rules.
- **Copy rules won over verbose disclosure**: the full carrier disclosure (incl. "message frequency varies") lives in `/terms`; first messages carry the compact version within the 160-char house limit.
- **Moderation is conservative pattern-matching** (clear abuse only) so normal gift chatter is never interrupted; upgrade path is an AI moderation endpoint behind an env flag.

## Needs human (this workstream)

- Legal review of `/privacy`, `/terms` (marked draft in a comment on each page).
- Set real `PHONE_ENC_KEY` / `PHONE_HASH_KEY` in production env before launch; the dev fallback key is public and must never protect production data.
- US A2P 10DLC / UK sender registration will fix exact disclosure wording requirements; re-check first-message copy then.
