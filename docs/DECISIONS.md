# Decisions

## Product and lifecycle

- The final user prompt dated 2026-12-12 supersedes the earlier public brief where they conflict. Topic branches may be merged into `public-v1` by Devin, while `main` remains untouched and unmerged.
- The simplified `OPEN -> DRAWN -> FINISHED` lifecycle is authoritative. The old budget-poll/payment/reveal chain is experimental and off by default.
- Payments are not part of the default product because the operator should not hold participant money and the core game must complete on plain SMS. `FEATURE_POT_PAYMENTS` and `FEATURE_BUDGET_VOTE` remain off; legacy rows may exist for migration compatibility but no default payment flow sends cards or blocks a draw.
- Real groups/polls are progressive enhancements only. Fan-out direct texts are the canonical portable behaviour, and native group creation failure must not fail a draw.
- `STOP` is compliance suppression, distinct from `LEAVE`. It does not immediately remove membership because `START` before the draw should restore participation. A player still opted out at draw time cannot receive assignments and is marked `LEFT` before assignments are made. The rejected alternative — immediate `LEAVE` on STOP — would make ordinary carrier opt-out/re-enable flow destructive to membership.
- Host pair visibility after finish is explicit opt-in through `SHOW PAIRS`; default hidden remains the safer privacy posture.

## Data and concurrency

- The custom Postgres-backed job model is preferred over a long-running worker dependency because the deployment target is Vercel serverless plus Supabase. Cron remains a sweep backstop while accepted webhooks run a small asynchronous batch.
- Viewer tokens are random 128-bit secrets shown only in private host messages and stored hashed.
- `outbox.game_id` is nullable. Compliance replies can be legally required before a game exists or after erasure, and inventing a system game would pollute counts and lifecycle logic. The down migration intentionally refuses to restore NOT NULL while null rows exist rather than silently deleting compliance evidence.
- Production membership lookup uses the joined `engine_list_memberships` RPC when migrated. Portable fallback queries remain for rolling deploys and the fake database. The rejected alternative — requiring the new RPC immediately — would make old application instances fail during rolling deploys.
- Draw/reopen critical sections use `engine_perform_draw`/`engine_reopen_draw` RPC transactions when available. Portable fallback uses optimistic conditional updates and `games.version`.
- Retention purges webhook/inbound rows older than 30 days and terminal sent/dead outbox rows older than 30 days. Non-terminal outbox rows are retained rather than silently dropping legally required or game-critical sends; they are operator-visible and retryable. This is a deliberate safety exception to the shortest literal reading of the retention requirement.
- Database player states are canonicalised to `JOINED`/`LEFT`; the engine port boundary still uses `ACTIVE`/`LEFT` because active membership semantics predate the tightened schema and the store owns the mapping.

## Web and operations

- Topic branches used `public-v1-ws-*` rather than `public-v1/ws-*` because Git cannot store both `refs/heads/public-v1` and nested refs below it. This is the smallest mechanical deviation from the prompt and preserves the required short-lived topic-branch model.
- `sms:` links use `sms:+number?&body=...` because Android parses the query after `?` while iOS reads `&body=`. A visible copy fallback backs it up.
- Live-board feed entries carry fixed category labels only, never raw message bodies or AI output summaries. Elf Workshop instrumentation stores fixed-category events and counts in `agent_events`; it never stores handles, DM text, pair data or AI descriptions.
- `/dashboard` requires the admin session rather than being deleted because it is an operator aggregate. `/api/join-info` never returns strangers' open game codes.
- Admin unlock rate limiting is in-memory per serverless instance (5 attempts / 15 min per IP). This is not global, but every instance an attacker touches still walls them; a shared durable rate limiter remains a possible hardening improvement.
- Console is not an implicit production provider. Missing/unsupported `MESSAGING_PROVIDER` in production is a configuration error rather than a silent no-op sender.
- CSP uses a per-request script nonce in Next.js 16 `proxy.ts`. `script-src` is `self` + nonce + `strict-dynamic` (with `unsafe-eval` only in development); `style-src` keeps `unsafe-inline` because React/Next inline style attributes cannot be nonce-bound and the final spec explicitly allows required inline styles. Routes depending on the nonce are dynamically rendered so static HTML never carries a stale nonce.
- Admin keeps demo controls only behind `DEMO_MODE` and operator authentication; game codes are not exposed in listings. Operator controls include failed-job retry and manual retention sweep.
- Referral marketing is removed by default. Landing `?ref=` rendering is behind `LANDING_REFERRAL` (default off) and no automatic post-game referral texts exist.

## AI and media

- AI is optional and vendor-neutral. Internal cost-cap planning rates are conservative budgeting inputs, not claims about any vendor's prices, and operators can override them by environment variables.
- Media understanding is a progressive enhancement. A body-less photo/voice note becomes a wish only after vision/transcription succeeds; otherwise the sender receives a polite typed-text fallback. Body text always wins over media.
- AI intent classification is secondary to deterministic parsing and is constrained to fixed intents/arguments. No AI is required for the rehearsal or core game.

## Verification and repository hygiene

- Existing child PRs #37–#40 were integrated into `public-v1` as a baseline; final integration satisfies the stricter final prompt rather than preserving their older lifecycle assumptions.
- The reference quality harness was rewired to the production path (`FakeDatabaseClient` + `PostgresConversationStore` + real engine + real webhook/job/outbox path + fake provider). Compressed-time pump loops disable artificial stale-claim recovery while the underlying conditional-claim tests still exercise parallel runners.
- The compressed-time rehearsal uses fixed fake numbers only and no AI key. Its transcript is deterministic and lives in `docs/REHEARSAL.md`.
- `canvas-confetti` and `motion` remain because they are used by existing UI/workshop presentation. `@luxorai/sandbox` and the Luxor public surfaces were removed.

## Final hardening decisions

- Operational redaction is content-free (`[redacted N chars]`). Preserving leading/trailing fragments can preserve exactly the sensitive part of a wish, name, handle or AI photo description; length is enough for operational debugging.
- Static `/live/MOCK` is the only public demo board. Database-backed demo games still require their own viewer token, because otherwise an operator-created real row would become public by accident.
- Public landing counts exclude `is_demo` games and non-outside/test players. Otherwise the product would market rehearsal traffic as real usage, violating the no-invented-metrics rule.
- Viewer links use a keyed 128-bit pseudorandom token derived from the unique game id and are stored only hashed. Derivation rather than one-shot randomness lets a redelivered/crashed onboarding worker reconstruct the same link without persisting the raw token; uniqueness still comes from the random game UUID plus the server secret.
- Still-opted-out players are removed in the same database transaction as a valid draw (`engine_perform_draw_v2`). Doing it before or after the draw in separate writes would leave unsafe half states after a crash.
- Broadcasts, assignments, forwarded receiver updates and scheduled nudges count as proactive recipient traffic for the 20/hour recipient cap. Direct answers to the sender's own inbound text may use the reply exception.
- Optional sender pools are sticky by game id. Linq uses the pool when creating native groups; Twilio uses it for direct fan-out. Unsupported pool knobs were removed rather than documented as working.
- Inbound media is fetched only from HTTPS Twilio hosts, the configured Linq API host, or explicit `AI_MEDIA_ALLOWED_HOSTS`; redirects are followed manually and revalidated. Without AI/media understanding, no media fetch is attempted. Bodyless media from a sender with no active game never invokes AI.
- Optional wishlist structuring compresses messy wishes after deterministic capture rules run. AI failure or malformed output always falls back to the deterministic wish text.
- Legacy `handleTrustKeyword` and `purgeExpiredPersonalData` implementations were removed because they encoded pre-final semantics (STOP immediately leaving games, a different retention schedule) and had no production callers. The conversation engine and canonical SQL retention sweep are the only production paths.
