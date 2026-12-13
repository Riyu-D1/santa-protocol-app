# Provider notes

## Linq

Port the existing client and webhook verification into `lib/messaging/adapters/linq`. Preserve sandbox constraints: a person must text first, first chat message must not contain links/effects, polls/cards/effects are iMessage-only, account-wide send limits apply, 429 responses use `Retry-After`, and webhooks are at-least-once so dedupe is mandatory. Native groups/polls are optional capabilities. Payment functionality is out of the default product.

## Twilio

Implement Programmable Messaging SMS against documented API behaviour with fixture tests only. Validate `X-Twilio-Signature` using the public algorithm over the URL and sorted form fields. There are no native multi-party SMS groups or polls, so the adapter reports no group/poll capability and the messaging layer uses fan-out plus numbered-text fallback.

## Fake

In-memory deterministic provider for tests and rehearsal. It records every outbound message, supports scripted inbound events, groups and poll capability flags, and must never perform network access. `/api/webhooks/fake` accepts the same JSON event shape in local/integration environments. In production it is hidden unless `FAKE_PROVIDER_HTTP=true` is deliberately set; always set `FAKE_WEBHOOK_SECRET` in that case.

## Console

Local development adapter that prints outbound messages to stdout with redacted handles. It is selected only when `MESSAGING_PROVIDER=console`.
