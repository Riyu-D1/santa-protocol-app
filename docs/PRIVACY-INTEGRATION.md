# Privacy integration requirements (WS privacy → WS-B/C/D)

How the other workstreams must consume the trust layer to satisfy final spec
2.2/2.7. Everything referenced below lives in `lib/trust/` (this workstream)
or the privacy migration `20261214000000_privacy_compliance.sql`.

## Handles (spec 2.7)

- **Every** handle in storage is normalised first: `normaliseHandle()` — E.164
  shape for phones, lowercase for emails. `MessagingProvider.normaliseHandle()`
  must implement the same canonicalisation, or delegate to `normaliseHandle`
  so all paths agree.
- Hash-keyed rows (`opt_outs.handle_hash`, `rate_limit_events.handle_hash`,
  `deletion_requests.handle_hash`) use `handleHash()` — salted SHA-256, salt
  from env `HANDLE_HASH_SALT`. Never implement hashing anywhere else.
- New env var required in production: **`HANDLE_HASH_SALT`** (random 32+ bytes,
  rotating it invalidates the opt-out list — treat like a signing key).
  Without it, hashing throws in production (dev falls back to a fixed dev-only
  salt). **`NEXT_PUBLIC_CONTACT_EMAIL`** feeds the HELP copy.

## Before every send (spec 2.7) — WS-B

- Before **every** send — each queue flush, each direct system text, including
  retries — call `isOptedOut(normalisedHandle, db)` and drop the message if
  true. Checking only at enqueue time is not enough (opt-out may arrive while
  queued). `filterOptedOut` exists for batch paths. Failure mode: the check
  fails open (send proceeds) — a DB outage must not wedge messaging; log it.
- The outbox payload must store normalised handles only.

## Keyword interception (spec 2.2) — WS-B/C

- `handleTrustKeyword` must run on inbound human DMs **before** any game or
  conversation logic. STOP/START/HELP/DELETE ME messages produce their
  compliance replies only and never reach the conversation engine.
- Ordering vs LEAVE: `DELETE ME` must be refused while the player is still in
  a game ("must LEAVE first"). The LEAVE command belongs to the conversation
  engine; players use it first, then DELETE ME works. The refusal copy is
  `deleteMeMustLeaveFirstText` — do not reword it in the engine.
- START lifting an opt-out does not rejoin a game; it only permits messaging.

## HELP copy — verbatim (spec 2.7)

`helpText()` already contains programme name, "Msg&data rates may apply",
"Reply STOP to opt out" and the contact email. Reply with it as-is.

## Conversation routing note for WS-C (CANCEL is a game command)

Bare `CANCEL` is **not** an opt-out keyword: the final spec reserves the
host-only `CANCEL` + `YES` confirmation flow as a game command owned by the
conversation engine (WS-C). The trust layer must not consume it. Global
opt-out keywords are exactly STOP, STOPALL, UNSUBSCRIBE, END, QUIT. Since
`CANCEL` is no longer intercepted before game logic, ordering is unchanged
for the remaining trust keywords.

## Retention job (spec 2.7) — WS-B/job runner

- Migration provides SQL functions `privacy_erase_handle(handle)` and
  `privacy_retention_sweep()` (30-day log purge; 30 days after FINISHED or
  CANCELLED: delete wishes, messages, assignments, guardian events, agent runs,
  tombstone player handles/names keeping counts).
- The runner must invoke `runRetentionSweep()` (from `lib/trust/retention.ts`)
  on a daily schedule, e.g. via `scheduled_tasks`/`runDueScheduledTasks` on the
  cron tick. Wire this in WS-B's job scheduling layer.
- `performDeleteMe` uses the same `privacy_erase_handle` SQL for DELETE ME and
  the `/api/privacy/delete` endpoint.

## Logging (spec 2.7)

- Never log a full handle, wish text or AI photo descriptions. Use
  `redactLogText`/`safeLogFields` (or pass only counts/ids) for any structured
  log that touches message bodies or handles. `maskHandle` is fine for
  operator-facing diagnostics.
- A unit test greps redacted helper output for E.164/email shapes
  (`lib/trust/handles.test.ts`) — extend it if new log helpers appear.

## Legal surfaces — WS-D

`/privacy`, `/terms`, `/how-it-works` pages are owned by WS-D. If PR38's
versions survive in the tree they are placeholders; the launch checklist
(8.7) requires completion before launch: entity name, contact details,
retention numbers, SMS opt-out section. Those pages must state the retention
numbers above verbatim (30-day operational logs; 30 days after FINISHED or
CANCELLED for game content) and the DELETE ME → LEAVE ordering.

## RLS

New tables (`opt_outs`, `rate_limit_events`) follow the existing default-deny
posture: RLS enabled, no permissive policies, service-role only. The SQL
functions are `security definer` and `revoke`d from public/anon/authenticated.
