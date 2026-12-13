# Decisions

- Final user prompt dated 2026-12-12 supersedes the earlier public brief where they conflict. In particular, topic branches may be merged into `public-v1` by Devin, while `main` remains untouched and unmerged.
- The simplified `OPEN -> DRAWN -> FINISHED` lifecycle is authoritative. The old budget-poll/payment/reveal chain is experimental and off by default.
- Payments are not part of the default product because the operator should not hold participant money and the core game must complete on plain SMS.
- Real groups/polls are progressive enhancements only; fan-out direct texts are the canonical portable behaviour.
- The custom Postgres-backed job model is preferred over a long-running worker dependency because the deployment target is Vercel serverless plus Supabase. Cron remains a sweep backstop.
- Viewer tokens are random secrets shown only in private host messages and stored hashed.
- Existing child PRs #37-#40 were integrated into `public-v1` as a baseline; final integration must satisfy the stricter final prompt rather than preserving their older lifecycle assumptions.
- Topic branches use `public-v1-ws-*` rather than `public-v1/ws-*` because Git cannot store both `refs/heads/public-v1` and nested refs below it. This is the smallest mechanical deviation from the prompt and preserves the required short-lived topic-branch model.

## WS-D (web and design) decisions

- **Branch named `public-v1-ws-d-web` instead of `public-v1/ws-d-web`**: git cannot store both `refs/heads/public-v1` and `refs/heads/public-v1/ws-d-web` (directory/file conflict on the remote). Verified by a rejected push; the dash form keeps the lineage obvious.
- **sms links use `sms:+number?&body=...`** exactly as the final prompt specifies: Android parses the query after `?`, iOS reads `&body=` — either way the body survives. A visible "copy the number and text JOIN" fallback backs it up on both `/` and `/j/<CODE>`.
- **Viewer tokens fail closed until WS-A's migration lands**: `verifyViewerToken` reads `viewer_token_hash` off the game row; rows without the column (all pre-migration games) simply have no board access. The mint/hash helpers in `app/live/_lib/viewer-token.ts` are the interface the engine should use when creating games.
- **Live board feed carries fixed category labels only** ("Message relayed", "Step completed"), never `body_redacted` or run output summaries — masking was judged insufficient because AI photo descriptions can ride in `output_summary`. The Elf Workshop beats still come from real `agent_events` rows whose summaries are already template-safe (`isPublicWorkshopSummary` drops pair/phone leaks).
- **Pairs require both FINISHED and the host `show_pairs` toggle**; legacy `REVEALED`/`CLOSED` states count as finished for pre-migration rows.
- **Payments hidden unless `FEATURE_POT_PAYMENTS=true`** — the pot is experimental per the spec.
- **`/dashboard` now requires the admin session** rather than being deleted: it is an operator aggregate of every game, and deleting it would remove a tool the operator panel builds on. `/api/join-info` never returns open game codes any more; the referral lookup only resolves codes the caller already knows.
- **Admin unlock rate limit is in-memory** (5 attempts / 15 min per IP per serverless instance). Not global, but every instance an attacker touches still walls them, and the comparison is constant-time. A shared store can replace it when one exists in `lib/db`.
- **Console is the implicit provider only outside production**. A missing `MESSAGING_PROVIDER` in production is a configuration error, not a silent no-op sender; local development still works without vendor credentials.
- **`outbox.game_id` is nullable**. Compliance replies can be legally required before a game exists or after erasure, and inventing a system game would pollute counts and lifecycle logic. The down migration intentionally refuses to restore NOT NULL while null rows exist rather than silently deleting compliance evidence.
- **CSP uses a per-request script nonce in Next.js 16 `proxy.ts`**. `script-src` is `self` + nonce + `strict-dynamic` (with `unsafe-eval` only in development); `style-src` keeps `unsafe-inline` because React/Next inline style attributes cannot be nonce-bound and the final spec explicitly allows required inline styles. Routes are dynamically rendered so static HTML never carries a stale nonce.
- **Admin keeps demo controls** because they are `DEMO_MODE`-gated and operator-only; game codes were removed from every listing per the spec.
- **Referral marketing surfaces removed**: landing `?ref=` rendering is behind `LANDING_REFERRAL` (default off), live-board referral counts are never populated, admin referral panel shows counts only without game codes.
- **`@luxorai/sandbox` has already been removed from package.json**; the remaining Luxor references are legacy core modules/tests owned by the conversation-engine cleanup. The public surfaces (`/luxor`, `/api/luxor`, demo components) are deleted.

### WS-D remaining decisions (continued)
- The `/live` index form now accepts the full board link (`/live/<CODE>?k=<token>`) or `CODE token`; bare codes only work for demo games, since real boards are token-gated.
- The Elf Workshop phase mapping (`PHASE_BY_STATE`) is keyed loosely (`Partial<Record<GameState | "FINISHED", ...>>` with a Lobby fallback) so both the legacy lifecycle and the incoming OPEN -> DRAWN -> FINISHED states map sensibly without a migration-time type break.
- Playwright screenshots are saved under `tests/e2e/.output/screenshots/` (gitignored per the final spec); the older `tests/e2e/screenshots/` directory was removed from the tree and ignored.
- **Known gaps vs the final spec**, documented rather than silently dropped:
  - Admin "failed jobs with retry": the operator panel shows queue depths (outbox/inbound_jobs/scheduled_tasks counts) but there is no retry button — the underlying job tables/queues are WS-A/B-owned and their retry semantics are not defined yet, so building a retry control against a guessed schema was judged worse than flagging it. Follow-up once core lands.
  - Admin "retention controls" (purge/delete-me sweeps) are not implemented in the UI for the same reason — deletion semantics live in the db layer owned by another stream.
  - The demo fixture's beats still include payment beats in the labelled DEMO scene; they are presentation-only, no payment UI or real payment data is exposed, and payments remain flag-gated off in real games.
- **Pre-launch migration filename correction**: `20261213000000_trust_safety.sql` was renamed to `20261213001000_trust_safety.sql` because Supabase migration versions must be unique. No migration content changed and no database has applied it; editing already-applied production migrations remains forbidden. The alternative of keeping duplicate versions was rejected because it can break `supabase migration up` during the human launch step.
