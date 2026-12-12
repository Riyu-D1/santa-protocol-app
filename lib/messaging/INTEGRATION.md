# WS-B messaging integration requirements

This branch implements the final messaging boundary without owning WS-A schema or WS-C conversation code. The exact contracts are in `lib/messaging/types.ts`; the legacy `lib/messaging/provider.ts` interface remains only because the pre-existing conductor/outbound modules still consume it.

## Required WS-A schema/helpers

`createDatabaseMessagingStore` is written against these final tables. Until they exist, use `MemoryMessagingStore` in tests/rehearsal; production job running is intentionally not claimed as complete.

- `inbound_jobs`: `id`, `provider`, `provider_event_id`, `event_json`, `status` (`queued/processing/processed/failed/dead`), `attempts`, `run_at`, unique `dedupe_key`, `last_error`, timestamps. Index `(status, run_at)`.
- final `outbox` shape: `id`, nullable `game_id`, `target_type`, `destination`, nullable `recipient_handle`, `text`, `provider`, unique `idempotency_key`, `status` (`queued/sending/sent/failed/dead/suppressed`), `attempts`, `next_attempt_at`, `claimed_at`, `replying_to_recipient`, `last_error`, timestamps. Index `(status, next_attempt_at)`.
- `scheduled_tasks`: `id`, nullable `game_id`, `kind`, `run_at`, `status` (`queued/processing/processed/failed/dead`), unique `dedupe_key`, `payload_json`, `attempts`, `last_error`, timestamps. Index `(status, run_at)`.
- `send_windows`: append-only fixed-window events with `id`, `window_key`, `window_start`, `created_at`. Index `(window_key, window_start)`. WS-A may replace this with atomic counter rows if `MessagingStore.incrementWindow` keeps the same atomic reservation semantics.
- final `opt_outs`: salted SHA-256 `handle_hash` plus opt-in/out timestamps. The store also reads the already merged transitional `suppression_list` table so STOP protection works before that migration lands.

`DatabaseClient.updateWhere` is present on latest `public-v1` and is used for atomic `queued -> processing/sending` claims. Do not replace it with read-then-write.

## Required WS-C integration

Register a conversation-engine `processInbound` implementation with `runMessagingJobs`. The default is a compatibility bridge that replays only legacy Linq raw payloads through the old processor; it is not the final engine and deliberately errors for other providers. The engine should consume `InboundEvent` values from `lib/messaging/types.ts` directly and emit messages only through `createMessenger(...).dm/broadcast`.

## Operational notes

- Webhook routes are fast-ack: verify/normalise, atomically dedupe in `webhook_events`, insert `inbound_jobs`, return, then opportunistically sweep with Next `after()`. `/api/jobs/run` is the durable catch-up sweep protected by `CRON_SECRET`.
- Twilio responses use empty TwiML. Twilio signature validation uses the exact request URL; if a proxy rewrites it, set `TWILIO_WEBHOOK_URL` to the public URL configured in Twilio.
- Linq `sendText` expects an existing Linq chat reference because Linq does not provide handle-directed sends for an already established direct chat in the ported client. WS-C should persist provider chat references when onboarding inbound players.
- `lib/linq/track.ts` and its external merryshipmas call are removed. The legacy processor still accepts an injected `track` dependency for old tests, but does nothing by default.
