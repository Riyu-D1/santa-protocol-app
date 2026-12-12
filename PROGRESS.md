# PROGRESS — public-v1 transformation

Running log for the hackathon-to-public-product transformation. Owned by all public-v1 sessions; append your phase's results here.

## Done

### Polish, docs and quality gates (this PR, `devin/1797115060-public-polish` → `public-v1`)

- **Landing page polish** (existing palette, no new colors):
  - Tagline is vendor-neutral: "Secret Santa run entirely by text message. No app, no sign-up, no passwords."
  - Removed the sponsor "Powered by Linq/Nebius/Luxor" section and the "Built for Merry Shipmas" footer line — hackathon copy has no place in the public product.
  - Added a real FAQ section ("Questions people actually ask") covering app-free joining, mixed phones, privacy of wishlists/matches, dropping out, and STOP.
  - Updated the 3-step copy and elf job descriptions to match the public flow (budget poll, codes, tracking who has bought rather than collecting money, since `PAYMENTS_MODE=none` is the default).
  - Accessibility already present (skip link, aria labels, focus outlines, `prefers-reduced-motion` handling) verified in place; kept intact.
- **`docs/COMMANDS.md`** — the full host/player/privacy text-command reference in plain language, covering JOIN/stray-JOIN recovery, START/STATUS/REMIND/CANCEL, BUDGET/DATE/EXCLUDE/DEADLINE, WISHLIST/ASK/BOUGHT/LEAVE, and STOP/START/HELP/DELETE ME.
- **`README.md`** rewritten for the public product: what it is, stack, quick start, command summary, env table, testing, deployment pointer, privacy commitments.
- **`.env.example`** rewritten: every variable documented inline with clearly fake example values, grouped by concern (messaging/AI/payments/Supabase/privacy/app/observability), with the free local-dev path (`MESSAGING_PROVIDER=fake`, `PAYMENTS_MODE=none`) stated at the top.
- **`docs/DEPLOY.md`** — exact steps for a fresh Vercel + Supabase deployment: migrations, env vars table, cron wiring, Linq and Twilio provider setup, the legal registration a human must do (US A2P 10DLC, UK sender rules), optional extras, and a smoke-test checklist.
- **CI** (`.github/workflows/ci.yml`): now runs on pushes to `public-v1` as well as `main` and on every PR; added `pnpm build` as a fourth gate after lint/typecheck/test.
- **Integration-test scaffolding** (`tests/integration/`):
  - `fake-provider.ts` — isolated in-memory messaging provider implementing the target interface (`sendDirect`/`createGroup`/`sendGroup`/`sendPoll`/`verifyWebhook`/`parseInbound`), with opt-out enforcement that throws if anything tries to text a STOPped phone.
  - `harness.ts` — in-memory reference model of the game flow (clearly marked scaffolding) with auto-start on the third join, instant poll close on the last vote, deterministic derangement matching, and duplicate-event dedupe.
  - `game-flow.test.ts` — 12 passing integration tests: full 5-player game, auto-start without a manual tick, stray bare JOIN, bad-code reply, STOP/START/DELETE ME mid-game, leave before/after lock, duplicate webhook delivery, concurrent joins, HELP.
- **Load-test script** (`scripts/load-test.ts`): 1,000 games × 5 players through the fake provider.

## Measured results (this machine, against the in-memory harness — NOT the production webhook path)

- 10,000 inbound events in 61 ms (~165k events/sec), latency p50 0.005 ms, p95 0.018 ms, p99 0.037 ms, max 1.402 ms.
- **0 stuck games** out of 1,000.
- These numbers measure the scaffolding harness only; they must be re-measured against the real webhook handler once it exists. The script prints which target it measured.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` (444 tests, 60 files) and `pnpm build` all pass on this branch.

## Decisions

- **Fake provider lives in `tests/integration/` rather than `lib/`** because `lib/messaging` (Phase 1) does not exist yet and other sessions own it. The interface mirrors the brief exactly so the real adapter can be dropped in and the tests rewired without changing scenarios. Documented in the file headers.
- **Landing page keeps the elves section** — the elves are product personality, not sponsor copy; only the vendor names (Linq/Nebius/Luxor) and hackathon references were removed.
- **Footer does not link to /privacy, /terms, /how-it-works yet** because those routes don't exist on `public-v1` at the time of this PR (Phase 3 scope, owned by another session). Adding dead links would be worse; the landing FAQ covers the same ground meanwhile.
- **No changes to existing text-command handlers in `lib/`** — the command surface is being rebuilt by the Phase 1/2 sessions; editing it here would collide. The UX contribution is `docs/COMMANDS.md` (the target contract) plus landing copy. "Where feasible" was judged as docs-only this round.
- **`.env.example` documents the target variable set** (`MESSAGING_PROVIDER`, `SANTA_NUMBERS`, `PAYMENTS_MODE`, `AI_*`, `PHONE_ENC_KEY`) alongside the currently-existing ones, so the file converges as phases land rather than being rewritten each time.
- **Example values in `.env.example` are filled in but obviously fake** (`example_not_real`, `+15550001234`) per the brief's "example value that is clearly fake".
- **CI runs on `main` and `public-v1`** — `main` stays protected because the hackathon entry is live there until judging ends.

## Needs human

- Register a real sender line (US A2P 10DLC or UK equivalent) before texting real people — see `docs/DEPLOY.md` section 4.
- Legal review of `/privacy`, `/terms`, `/how-it-works` once Phase 3 lands them.
- Real provider keys (Linq or Twilio) in Vercel env settings when going live.

## Left (owned by other public-v1 sessions, tracked here for visibility)

- Phase 1: `lib/messaging` provider interface + adapters, AI provider generalisation, payments module, removal of Merry Shipmas/Luxor/judge endpoints.
- Phase 2: durable job queue, explicit state machine in `lib/`, outbox rate limiting, concurrency locks, observability.
- Phase 3: opt-out enforcement in the real stack, phone encryption, moderation, RLS, legal pages.
- Rewire `tests/integration` and `scripts/load-test.ts` from the scaffolding harness to the real webhook handler, then re-record load numbers above.
