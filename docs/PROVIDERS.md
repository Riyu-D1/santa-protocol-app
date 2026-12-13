# Messaging providers

Core code imports only `lib/messaging`; vendor details live in `lib/messaging/adapters`. `MESSAGING_PROVIDER` selects `linq`, `twilio`, `fake` or `console`. Production fails closed when the variable is missing or unsupported.

## Capability matrix

| Feature | Linq | Twilio | Fake | Console |
| --- | --- | --- | --- | --- |
| direct text | yes | yes | yes | stdout |
| native multi-party groups | yes, when participants have texted first | no | configurable | no |
| native polls | yes | no | yes | no |
| effects/rich cards | yes | no | yes | no |
| webhook signatures | Standard Webhooks signature | Twilio HMAC signature | optional test secret | none |
| portable fallback | direct fan-out | direct fan-out | direct fan-out | n/a |

## Linq adapter

Implementation: `lib/messaging/adapters/linq.ts` plus the existing HTTP client in `lib/linq/client.ts`.

Environment:

- `LINQ_API_KEY`
- `LINQ_API_BASE` (defaults to the partner API base when unset)
- `LINQ_FROM_NUMBER` or `LINQ_FROM_NUMBERS`
- `LINQ_WEBHOOK_SECRET`

Webhook route: `/api/webhooks/linq`. `/api/linq/webhook` is a temporary alias for an already registered webhook URL and forwards to the same fast-ack durable path.

Behaviour and constraints:

- Participants must text the line before they can be messaged.
- First chat messages must not contain links or effects. The engine's first host/guest messages are plain text; links are sent only after the first inbound contact.
- Account/provider rate limits are enforced through durable `send_windows` counters. `429`/`Retry-After` feeds outbox backoff.
- Webhooks are at-least-once; event/message ids are atomically deduped.
- Native groups and polls are progressive enhancements only. Group creation is attempted at draw time within capability limits; failure falls back to direct fan-out.
- Payment/card functionality is not part of the default product.

Outbound calls use the partner chat/message endpoints. Group creation calls the create-chat endpoint and then attempts a display-name update; failure to set a display name does not fail the game.

## Twilio adapter

Implementation: `lib/messaging/adapters/twilio.ts` and `lib/messaging/adapters/twilio-signature.ts`.

Environment:

- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_FROM_NUMBER` or pool `TWILIO_FROM_NUMBERS`
- optional `TWILIO_WEBHOOK_AUTH_TOKEN` when a different webhook-signing token is configured
- optional `TWILIO_WEBHOOK_URL` when a proxy rewrites the public URL used in the Twilio console

Webhook route: `/api/webhooks/twilio`. Successful responses are empty TwiML (`<Response/>`).

Behaviour:

- Outbound messages use `POST /2010-04-01/Accounts/{AccountSid}/Messages.json` with form-encoded `From`, `To`, `Body` and an idempotency key header.
- Inbound webhooks are form-encoded. `X-Twilio-Signature` is validated using Twilio's public HMAC algorithm over the exact webhook URL plus sorted POST fields.
- `NumMedia`/`MediaUrl<n>`/`MediaContentType<n>` fields are normalised into provider-independent media entries. Media bytes are fetched only later by the optional AI media-understanding path, never on the webhook acknowledgement path.
- Twilio SMS has no native multi-party groups or polls. Broadcasts use durable direct fan-out; numbered-text poll fallback is a messaging-layer concern, not engine behaviour.
- US A2P 10DLC or applicable sender registration is a human launch task.

Recorded fixtures in `lib/messaging/fixtures/flow/twilio/` are synthetic and replayed without network access in `lib/messaging/recorded-flow.test.ts`.

## Fake adapter

Implementation: `lib/messaging/adapters/fake.ts`.

- Deterministic/in-memory for tests and rehearsal.
- Records outbound messages through its test sink and never performs network sends.
- `/api/webhooks/fake` accepts the same JSON event shape in local/integration environments. Production exposure is deliberately restricted; use a secret if enabling it.
- `FAKE_NATIVE_GROUPS=false` exercises the SMS-style fan-out fallback; `true` exercises progressive native groups.

`pnpm rehearse` uses this adapter and fake database with no AI key.

## Console adapter

Implementation: `lib/messaging/adapters/console.ts`.

- Local-development adapter selected with `MESSAGING_PROVIDER=console`.
- Prints redacted outbound messages to stdout.
- Has no webhook and therefore cannot receive real inbound traffic.

## Adding a provider

1. Implement `MessagingProvider` in `lib/messaging/adapters/<name>.ts` without changing engine code.
2. Add the provider name to the registry union and `finalMessagingProviderName` validation.
3. Add a route under `app/api/webhooks/<name>/route.ts` that calls `handleWebhookRequest`.
4. Add recorded signature/normalisation fixtures and replay tests with no network.
5. Document capabilities honestly. If groups/polls are unsupported, do not emulate them inside the adapter; the portable messaging layer owns fallback semantics.
6. Add `.env.example` names with fake values only and update this file.

## Inbound media safety

Vision/transcription is optional. Media bytes are fetched only over HTTPS from Twilio media hosts, the configured Linq API host, or comma-separated extra hosts in `AI_MEDIA_ALLOWED_HOSTS`. Redirects are revalidated manually, responses are capped at 5 MB, and media bytes are never logged or stored.
