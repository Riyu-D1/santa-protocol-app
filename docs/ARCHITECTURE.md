# Target architecture

## Request flow

1. Provider webhook reaches `app/api/webhooks/<provider>/route.ts` (the legacy `/api/linq/webhook` only forwards).
2. The adapter verifies the provider signature and normalises the payload into `InboundEvent` values.
3. The route atomically claims provider event ids in `webhook_events`, writes `inbound_jobs`, acknowledges within two seconds, and defers work with Next `after()`.
4. `lib/jobs/runner` processes inbound jobs, game mutations, outbound delivery and scheduled tasks in bounded batches. `/api/jobs/run` is the protected sweep endpoint.
5. Conversation events enter `lib/engine`, which owns commands, routing, lifecycle transitions and deterministic fallbacks.
6. All outbound messages go through the Guardian, then durable outbox rows, then atomic claims, rate limits and the selected messaging provider.

```text
provider webhook -> adapter verify/normalise -> webhook_events dedupe
  -> inbound_jobs -> conversation engine -> domain tables
  -> Guardian -> outbox -> atomic claim/rate limit -> provider send
scheduled_tasks -> job runner -> nudges / auto-finish / retention
```

## Modules

- `lib/game`: state enum, transition guards, conditional transition helpers, code generation, currency inference.
- `lib/engine`: conversation router, command parser/synonyms, lifecycle orchestration, copy, deterministic fallback behaviour.
- `lib/messaging`: provider interface and registry; `broadcast`/`dm` semantics; durable outbox; provider adapters in `lib/messaging/adapters`.
- `lib/jobs`: job types, claiming, retry/backoff, dead letters, `/api/jobs/run` implementation.
- `lib/trust` or `lib/privacy`: keyword handling, suppression, deletion, retention, moderation and rate limits.
- `lib/agents/matchmaker`: pure deterministic draw algorithm, retained and property-tested.
- `lib/agents/giftscout`: optional gift ideas behind the vendor-neutral AI layer.
- `lib/guardian`: final outbound safety gate, fail closed.
- `lib/db`: typed database client with conditional update and claim helpers plus an in-memory fake for tests.
- `app`: public web surfaces, admin surface, provider webhook aliases and job routes.

## Data model additions

- `games`: six-character `code`, `host_handle`, `state`, `version`, `exchange_date`, `finished_at`, `cancelled_at`, `viewer_token_hash`, `purged_at`.
- `players`: `handle_normalised`, display name, `name_set_at`, per-game state.
- `inbound_jobs`: normalised event payload, status, attempts, run-at, dedupe key.
- `scheduled_tasks`: game/idempotency scoped nudges, auto-finish and retention work.
- `outbox`: atomic claim fields, next attempt, provider, recipient hash, status including sending/sent/failed/dead-letter.
- `send_windows`: atomic per-provider/per-recipient counters.
- `opt_outs`: salted handle hash, opted-out and re-enabled timestamps.
- `viewer_tokens` or hashed token column: random 128-bit viewer access token, hash only at rest.
- `webhook_events`: raw payload retained briefly for replay then purged.

Indexes must cover direct handle lookup, game state/host lookup, due jobs/tasks, and outbox claiming.

## Provider boundary

Core modules import only `lib/messaging`. Provider adapters may import vendor SDKs or vendor HTTP details. An ESLint `no-restricted-imports` rule prevents provider adapter imports outside that boundary.

Provider capability matrix:

| feature | linq | twilio | fake | console |
| --- | --- | --- | --- | --- |
| direct text | yes | yes | yes | stdout |
| native groups | yes, inbound-first | no | yes | no |
| polls | yes | numbered-text fallback | yes | no |
| signature verification | Standard Webhooks | Twilio HMAC | test-only | none |

## Concurrency model

- Webhook event dedupe is atomic by event id/message id.
- Game transitions compare expected state and increment `games.version`.
- Outbox rows transition `queued -> sending` in one conditional update before send.
- Job rows use equivalent conditional claims; where Postgres RPC is available, game mutations also run under `pg_advisory_xact_lock(hashtext(game_id))`.
- All externally visible effects use idempotency keys.
