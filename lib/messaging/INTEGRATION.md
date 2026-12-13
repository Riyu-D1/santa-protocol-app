# WS-B messaging integration requirements

This branch implements the final messaging boundary against the WS-A schema now merged into `public-v1`. The exact provider contracts are in `lib/messaging/types.ts`; the legacy `lib/messaging/provider.ts` interface remains only because pre-existing conductor/outbound modules still consume it.

## WS-A schema mapping

`createDatabaseMessagingStore` uses the real merged tables rather than parallel messaging tables:

- `inbound_jobs`: provider, `dedupe_key`, `run_at`, attempts and `last_error` map directly. The normalised `InboundEvent` and provider event id are stored inside `payload_json` because the physical table intentionally has one JSON payload column. Database status `claimed` maps to the messaging-layer `processing`; `done` maps to `processed`.
- `outbox`: `chat_id`, `idempotency_key`, `attempts`, `not_before`, `next_attempt_at`, `claimed_at`, `provider` and `recipient_hash` map directly. Final-message fields (`target_type`, text, recipient handle, reply state, provider message id and last error) are stored in `payload_json` because the WS-A physical outbox is intentionally generic.
- `scheduled_tasks`: kind, `dedupe_key`, `run_at`, attempts, `payload_json` and `last_error` map directly with the same `claimed/done` status mapping as inbound jobs.
- `send_windows`: counter rows use `(scope, key, window_start)`. Claims use conditional count compare-and-set updates; callers pass a limit so over-limit reservations do not consume extra quota.
- `opt_outs`: checked through the canonical `lib/trust/opt-outs` helper before every direct send.

`DatabaseClient.updateWhere` is required and used for due-aware atomic `queued -> claimed/sending` transitions. The claim includes `run_at/next_attempt_at <= now`, so a row requeued for backoff cannot be immediately reclaimed by a parallel worker.

## Remaining WS-A schema gap

The merged `outbox.game_id` column is still `NOT NULL`. The final product needs compliant direct sends that can occur before/after a game context exists (for example HELP/STOP/DELETE ME), while the final spec also says all outbound goes through the durable outbox. WS-A must either make `outbox.game_id` nullable or provide a blessed system-game row. Until then, production insertion of a no-game direct job is rejected by the database constraint. Game-scoped traffic is unaffected.

## Required WS-C integration

Register a conversation-engine `processInbound` implementation with `runMessagingJobs`. The default is a compatibility bridge that replays only legacy Linq raw payloads through the old processor; it is not the final engine and deliberately errors for other providers. The engine should consume `InboundEvent` values from `lib/messaging/types.ts` directly and emit game messages only through `createMessenger(...).dm/broadcast`.

The Guardian integration boundary is still owned by WS-C: existing outbound traffic remains Guardian-checked in `lib/linq/outbound`, while the new engine must run the same fail-closed Guardian check before calling the final messenger. Do not bypass `createMessenger` with direct provider calls.

`MessagingStore.insertScheduledTask` is the scheduler write API for nudges, auto-finish and other future game work. Register task kinds with `createScheduledTaskHandler`; unknown kinds fail safely instead of being silently dropped.

## Operational notes

- Webhook routes are fast-ack: verify/normalise, atomically dedupe in `webhook_events`, insert `inbound_jobs`, return, then opportunistically sweep with Next `after()`. `/api/jobs/run` is the durable catch-up sweep protected by `CRON_SECRET` and processes inbound jobs, outbox jobs and scheduled tasks within a 45 second messaging budget.
- `/api/jobs/run` ensures one `retention.sweep` scheduled task per UTC day and its handler invokes the privacy migration's `privacy_retention_sweep` through `runRetentionSweep()`.
- Twilio responses use empty TwiML. Twilio signature validation uses the exact request URL; if a proxy rewrites it, set `TWILIO_WEBHOOK_URL` to the public URL configured in Twilio.
- Linq `sendText` expects an existing Linq chat reference because Linq does not provide handle-directed sends for an already established direct chat in the ported client. WS-C should persist provider chat references when onboarding inbound players and pass both the chat reference (`to`) and canonical person handle (`recipientHandle`) when enqueueing a DM through a chat reference, so opt-out and per-recipient rate limits apply to the person rather than the chat id.
- `lib/linq/track.ts` and its external merryshipmas call are removed upstream/in this branch lineage. No replacement tracking exists.
