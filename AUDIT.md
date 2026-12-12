# Santa Protocol public-v1 audit

Date: 2026-12-12
Base audited: `main` at `5bb3c15`, branch `public-v1` initially identical.

## Architecture map

### Application surfaces

- Next.js App Router, TypeScript, React 19, Tailwind.
- Public landing page: `app/page.tsx`, `app/(site)/*`.
- Invite/open-in-SMS page: `app/j/[code]/*`.
- Live board: `app/live/[code]/page.tsx` plus `app/live/_components/*` and the React Three Fiber workshop.
- Admin/debug dashboard: `app/admin/*` protected by `ADMIN_TOKEN` in `app/admin/auth.ts`.
- Luxor sponsor demo page: `app/luxor/page.tsx`.
- Contact card: `app/api/contact.vcf/route.ts`.

### API routes

- `POST /api/linq/webhook` — Linq webhook ingress, signature verification, dedupe claim, processing.
- `GET /api/cron/tick` — cron sweep/backstop for poll closing, game recovery, outbox delivery, reminders/reconciliation.
- `GET /api/health` — shallow health plus git SHA and rehearsal flag.
- `GET /api/ai/telemetry` — latest AI telemetry, sponsor/model-facing debug surface.
- `GET /api/contact.vcf` — contact card for the Santa number.
- `GET /api/join-info` — invite metadata.
- `GET /api/dashboard/state`, `GET /api/dashboard/stream` — admin/live state reads.
- `POST /api/demo/start`, `POST /api/demo/advance`, `POST /api/demo/leak` — hackathon/demo controls behind `DEMO_MODE` and admin token checks.
- `POST /api/luxor/run` — sponsor demo execution endpoint.
- `POST /api/payments/demo-mark-paid` — test-mode payment bypass.
- `POST /api/payments/webhook-reconcile` — payment reconciliation helper.

No `/api/turns` or `/api/brain` route exists.

### Core modules

- `lib/linq/` — Linq client, webhook signature/normalisation/deduplication, inbound processor, group creation, polls, outbound queue, invite helpers, privacy redaction, Merry Shipmas tracking.
- `lib/agents/conductor/` — game progression, group creation, budget poll creation/close, state advancement, group-message replies, gift scout/payment/reveal orchestration.
- `lib/agents/matchmaker/` — seeded draw logic and draw announcement.
- `lib/agents/interviewer/` — wishlist interview and AI extraction/replies.
- `lib/agents/giftscout/` — gift ideas, Luxor sandbox adapter, AI reply composition.
- `lib/agents/treasurer/` — pot payment requests, demo payment mode, Linq payment reconciliation.
- `lib/agents/santa/` — reveal flow.
- `lib/guardian/` — deterministic outbound safety checks/redaction.
- `lib/ai/` — OpenAI-compatible clients but with hardwired Nebius-first/OpenAI-fallback behaviour, telemetry, vision and transcription.
- `lib/db/` — typed Supabase table helpers.
- `lib/types/` — zod contracts and database types.
- `lib/workshop/` — public live-board event summaries.

### Database tables

Initial schema plus later agent events:

- `games` — game code/state/budget/currency/exchange date/group chat/poll id/referral metadata/demo flag.
- `players` — handle, display name, DM chat id, state, consent, demo/outside-user marker, join source.
- `exclusions` — pairwise draw exclusions.
- `assignments` — giver/receiver pairs and seed.
- `wishes` — likes/dislikes/sizes/notes/source/raw media reference/vision summary.
- `gift_ideas` — generated ideas and mock/source labelling.
- `payments` — payment request/status/card message.
- `agentcards` — payment-card/agent metadata.
- `messages` — redacted inbound/outbound message log.
- `guardian_events` — outbound rule evidence.
- `webhook_events` — event-id/message-id dedupe and processing state.
- `polls` — poll options/votes/closing/result.
- `outbox` — queued outbound messages with idempotency key, attempts, status and not-before.
- `agent_runs` — model/agent execution metadata.
- `agent_events` — public-safe live-board beats.

RLS is enabled on every table, but no anon/authenticated policies are defined. This effectively makes the tables service-role-only; server code uses the service role. That is safe by default but needs an explicit audited policy matrix and migration comments for the public product.

### Environment variables currently referenced

Messaging: `LINQ_API_KEY`, `LINQ_API_BASE`, `LINQ_FROM_NUMBER`, `LINQ_WEBHOOK_SECRET`, `LINQ_REHEARSAL`.

AI: `NEBIUS_API_KEY`, `NEBIUS_BASE_URL`, `NEBIUS_VISION_MODEL`, `NEBIUS_MODEL_ID`, `NEBIUS_TEXT_MODEL`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_TRANSCRIBE_MODEL`.

Sponsor/demo: `LUXOR_API_KEY`, `LUXOR_MODE`, `DEMO_MODE`, `MS_INGEST_KEY`.

Data/app: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_JOIN_NUMBER`, `ADMIN_TOKEN`, `CRON_SECRET`, `VERCEL_GIT_COMMIT_SHA`, `GIT_SHA`.

### External calls

- Linq partner API (`https://api.linqapp.com/api/partner/v3`) for messages, groups, polls, payment requests and webhook signatures.
- Nebius Token Factory (`https://api.tokenfactory.nebius.com/v1/`) as the primary OpenAI-compatible model endpoint.
- OpenAI as fallback/transcription.
- Luxor Agent Cloud sandbox for gift search demo.
- Merry Shipmas ingest through `lib/linq/track.ts` using `MS_INGEST_KEY`.
- Supabase Postgres/REST through `@supabase/supabase-js`.
- No direct Stripe integration exists; payments are Linq payment requests or labelled demo rows.

### Schedules

- Vercel cron: daily 06:00 `/api/cron/tick` in `vercel.json`.
- GitHub Actions: every 15 minutes `.github/workflows/tick.yml` calls production `/api/cron/tick` with `CRON_SECRET`.
- Progression is therefore cron-backed even though some progression now happens inline.

## Hackathon/sponsor-specific coupling

Must remove, isolate, or protect before public launch:

- README and landing copy state Merry Shipmas hackathon provenance.
- `lib/linq/track.ts` posts hashed users to Merry Shipmas; `MS_INGEST_KEY` is documented and webhook processing calls it for most inbound users.
- `app/luxor/page.tsx`, `app/api/luxor/run/route.ts`, `lib/agents/giftscout/luxor/*`, `@luxorai/sandbox`, `LUXOR_*` envs and Luxor README/judge docs are sponsor-specific.
- `docs/JUDGES.md`, `SUBMIT.md`, `TEAM.md`, `WINDOWS.md`, `prompts/`, and hackathon multi-window process docs are not public-product docs.
- `NEBIUS_*` is hardwired as primary in `lib/ai/reply.ts`, interviewer replies and Gift Scout replies; there is no generic `AI_BASE_URL`/`AI_MODEL` provider abstraction.
- Nebius telemetry is surfaced publicly in the live board (`LiveNebiusBadge`) and `/api/ai/telemetry`.
- Linq is imported directly throughout conductor/treasurer/processor; no provider-neutral messaging interface exists.
- `DEMO_MODE` creates fake payment rows/messages and demo controls; acceptable for local tests only if fully isolated from production payment logic, but the brief requires replacing it with a payments module defaulting to `none`.
- `/api/demo/*` endpoints exist. They are token/mode protected but are still hackathon operational surface.
- Referral/outside-user/dashboard features were built for hackathon evidence and need product review.

## Known bugs and current risk assessment

1. **Auto-start stall** — partly mitigated: `startPollingIfReady` is called inline on `player.joined`, and `recoverOpenGames` is a cron backstop. However group creation, outbound intro, poll creation, poll row insert and state update are not transactional and failure leaves partial states. There is no durable job retry independent of cron, and provider failure can still strand games between steps.
2. **Stray hosts** — still present by design: a bare `JOIN` from a new sender creates a one-person host game immediately in `handleZeroSignupJoin`. Existing players only get a reminder. There is no pending-invite correlation, no NEW-or-code clarification, and no 24h expiry of empty one-person games.
3. **Free-text/group commands ignored** — group text only triggers AI question answering when it looks like a question. There are no explicit START/STATUS/REMIND/HELP/LEAVE/CANCEL commands or deterministic host-command handling.
4. **Poll closing depended on cron** — partly mitigated: `closePollIfEveryoneVoted` runs on each vote. It still depends on provider poll tally accuracy, has no durable deadline worker, and concurrency is not locked. Cron remains necessary rather than a backstop.
5. **Webhook speed/replay** — signature verification and dedupe exist, and duplicate events return 200. But the route forces `processInline: true`, so slow AI/provider/database work happens before response. Failed events are marked failed with no retry/dead-letter lifecycle.
6. **State machine mismatch** — current states are `DRAFT → OPEN → POLLING → LOCKED → DRAWN → INTERVIEWING → COLLECTING → READY → REVEALED → CLOSED`; the target public lifecycle is different (`OPEN → GROUPED → POLLING → LOCKED → MATCHED → REMINDING → DONE`, plus cancelled/expired). Transitions are simple forward-index checks and no audit row per transition exists.
7. **Outbox limitations** — idempotency exists, but status is only `queued/sent/failed`; no dead-letter state, provider-specific rate-limit state, Retry-After handling, exponential backoff algorithm, or alerting.
8. **Concurrency** — no row lock/advisory lock around game transitions; duplicate/concurrent webhook processing can double-advance or double-send before idempotency protects individual messages.
9. **Privacy/compliance** — phone/handle values are stored plaintext in `players.handle`; redaction happens in logs/message bodies but not encrypted-at-rest application storage. Only STOP/LEAVE are recognised, not the full required keyword set. There is no global suppression list or DELETE ME flow. Personal-data purge does not exist.
10. **Payments** — payment flow is Linq-centric and USD-only. Demo payments can represent money status even though no money moved. No payment-module modes `none`/`stripe` exist.
11. **Observability** — logs are ad hoc; phone redaction exists in some paths. `/api/health` does not check DB, queue, or configured messaging provider. No OpenTelemetry/Sentry flag.
12. **Scale** — no queue primitive, no sender-number pool, no provider-agnostic fan-out group mode, no measured load test.

## Positive existing behaviour to preserve

- Webhook signature verification uses Standard Webhooks style validation with timestamp tolerance.
- Webhook event dedupe uses event id and inbound message id.
- Outbound messages have idempotency keys and a Guardian safety layer.
- Budget poll creation is already attempted inline when the third player joins.
- Poll close is already attempted as soon as the tally reaches active-player count.
- Matching uses a deterministic seed and supports exclusions.
- The live workshop has low-power/reduced-motion fallbacks and a public-safe event model.
- Phone numbers are masked/redacted in several user-visible/log paths, though not comprehensively.

## Audit conclusions

The hackathon codebase is broader than the brief implies: several requested fixes have partial implementations already, but they are fragile because progression is synchronous, non-transactional and cron-backed. Public-v1 should not be a light cleanup. It needs a provider-neutral messaging core, a durable transition worker, explicit compliance state, and removal/isolation of sponsor surfaces before scale and polish work can be trusted.
