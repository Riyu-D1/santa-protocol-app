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

---

## Polish, docs and quality gates — PR #37 (`devin/1797115060-public-polish` → `public-v1`)

### Done in this PR

- **Landing page polish** (existing palette, no new colors):
  - Vendor-neutral tagline: "Secret Santa run entirely by text message. No app, no sign-up, no passwords."
  - Removed the sponsor "Powered by Linq/Nebius/Luxor" section and the "Built for Merry Shipmas" footer line.
  - Added a real FAQ section covering app-free joining, mixed phones, privacy of wishlists/matches, dropping out, and STOP.
  - Updated the 3-step copy and elf job descriptions for the public flow (budget poll, codes, tracking who has bought since `PAYMENTS_MODE=none` is the default).
  - Existing accessibility features (skip link, aria labels, focus outlines, `prefers-reduced-motion`) verified intact.
- **`docs/COMMANDS.md`** — full host/player/privacy text-command reference in plain language: JOIN/stray-JOIN recovery, START/STATUS/REMIND/CANCEL, BUDGET/DATE/EXCLUDE/DEADLINE, WISHLIST/ASK/BOUGHT/LEAVE, STOP/START/HELP/DELETE ME.
- **`README.md`** rewritten for the public product; **`.env.example`** rewritten with every variable documented inline and clearly fake example values; **`docs/DEPLOY.md`** fresh Vercel + Supabase deploy guide including human legal registration (US A2P 10DLC, UK sender rules).
- **CI** (`.github/workflows/ci.yml`): runs on pushes to `public-v1` as well as `main` and on every PR; added `pnpm build` as a fourth gate.
- **Integration-test scaffolding** (`tests/integration/`): isolated in-memory fake messaging provider implementing the target interface (`sendDirect`/`createGroup`/`sendGroup`/`sendPoll`/`verifyWebhook`/`parseInbound`); in-memory harness clearly marked as scaffolding; 12 passing end-to-end scenarios — full 5-player game, auto-start with no manual tick, stray bare JOIN, bad-code reply, STOP/START/DELETE ME mid-game, leave before/after lock, duplicate webhook delivery, concurrent joins, HELP.
- **`scripts/load-test.ts`** — 1,000 games × 5 players through the fake provider.

### Measured results (this machine, in-memory harness — NOT the production webhook path)

- 10,000 inbound events in 61 ms (~165k events/sec); latency p50 0.005 ms, p95 0.018 ms, p99 0.037 ms, max 1.402 ms.
- **0 stuck games** out of 1,000. Numbers measure the scaffolding harness only and must be re-recorded against the real webhook handler once it lands; the script prints which target it measured.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` (444 tests / 60 files) and `pnpm build` all green on the branch at time of writing.

### Decisions in this PR

- Fake provider lives in `tests/integration/` rather than `lib/` because `lib/messaging` (Phase 1) did not exist when this was written and is owned by another session; the interface mirrors the brief exactly so scenarios rewire unchanged.
- Landing keeps the elves section — product personality, not sponsor copy; only vendor names and hackathon references were removed.
- Footer does not link to /privacy, /terms, /how-it-works yet because those routes do not exist on `public-v1` (Phase 3 scope); dead links would be worse.
- No edits to existing command handlers in `lib/` — that surface is being rebuilt by Phase 1/2 sessions; the command-UX contribution is the documented contract in `docs/COMMANDS.md`.
- `.env.example` documents the target variable set alongside currently-existing ones so the file converges as phases land.
- Example values are filled in but obviously fake (`example_not_real`, `+15550001234`) per the brief.

## Acceptance evidence

Not yet complete.
