# APIS

Anything marked **VERIFY** has not been confirmed against a live call. Nothing here is invented: every endpoint below comes from the linked docs. When unsure, fetch https://docs.linqapp.com/channel/imessage/llms-full.txt and read it.

## Linq iMessage / Partner API v3
- Base: `https://api.linqapp.com/api/partner/v3` (env `LINQ_API_BASE`). Auth: `Authorization: Bearer $LINQ_API_KEY`.
- Docs index: https://docs.linqapp.com/llms.txt . iMessage docs: https://docs.linqapp.com/channel/imessage/ . OpenAPI: https://cdn.linqapp.com/openapi/linq-api-v3.yaml . TypeScript SDK package named in docs: `@linqapp/sdk`.
- Hackathon page and starter prompt: https://linqapp.com/hackathon
- Sandbox guide: https://help.linqapp.com/linq-sandbox

| Need | Call | Doc |
|---|---|---|
| Send first message / create chat (DM or group, up to 31 handles in `to`) | `POST /v3/chats` with `from`, `to[]`, `message` (initial message required) | https://docs.linqapp.com/channel/imessage/api/resources/chats/methods/create/ |
| Reply in a chat | `POST /v3/chats/{chat_id}/messages` | https://linqapp.com/hackathon |
| Add a participant (groups of 3+ only) | `POST /v3/chats/{chatId}/participants` body `handle` | https://docs.linqapp.com/channel/imessage/api/resources/chats/subresources/participants/index.md |
| Name a group (separates parallel groups with the same members) | `PUT /v3/chats/{chatId}` (display_name) | create-chat doc above; **VERIFY** body |
| Webhook subscription | `POST /v3/webhook-subscriptions` (events, target URL; returns signing secret) | https://docs.linqapp.com/channel/imessage/guides/webhooks/ |
| List webhook event types | `GET /v3/webhook-events` | same |
| Poll create | `POST /v3/chats/{chatId}/polls` body `{poll:{options:[{text}], idempotency_key}}` (min 2 options, no title field, chat must already exist) | https://docs.linqapp.com/channel/imessage/guides/messaging/polls/ |
| Poll add option / vote / tally | `POST /v3/messages/{messageId}/poll/options`, `.../poll/votes` (`option_id`, `operation` add/remove), `GET /v3/messages/{messageId}/poll` | same |
| Effects | `message.effect = {name, type}` on a send. Screen: confetti, fireworks, lasers, sparkles, celebration, hearts, love, balloons, happy_birthday, echo, spotlight. Bubble: slam, loud, gentle, invisible. iMessage only | create-chat doc above |
| Payment request | `POST /v3/payment_requests` (amount in minor units, min 50 for usd; currency `usd` only; returns `checkout_url`) | https://docs.linqapp.com/channel/imessage/api/resources/payment_requests/methods/create/ |
| Payment card in chat | `POST /v3/chats/{chatId}/messages` with `message.experience = {name: "agentpay", action: "request_payment", params: {checkout_url}}`; card turns to "Paid" in place | https://docs.linqapp.com/channel/payments/guides/payments/sending-payment-links/ |
| Payment link alternative | `parts: [{type: "link", value: checkout_url}]` (must be the only part) | same |
| Payment webhooks | `payment.succeeded`, `payment.canceled`, `payment.expired` | https://docs.linqapp.com/channel/payments/guides/payments/webhooks/index.md |
| Agentcard (agent pays a merchant with a single-use virtual card) | Payments API: connect customer handle, create payment, get credentials | https://docs.linqapp.com/channel/payments/guides/agentcard/index.md , quickstart: https://docs.linqapp.com/channel/payments/guides/agentcard/quickstart/index.md |
| Voice (answer calls on the Linq number via SIP; works with OpenAI, ElevenLabs, LiveKit, Grok Voice etc.) | SIP profiles API | https://docs.linqapp.com/channel/voice/llms.txt |
| Inbound voice notes / photos | `message.received` webhook: media part `{type: "media", url, mime_type, filename}`; CAF voice memos arrive as M4A | https://docs.linqapp.com/channel/imessage/guides/messaging/voice-memos/ , https://docs.linqapp.com/channel/imessage/guides/messaging/attachments/ |

### Webhooks
- Headers (Standard Webhooks): `webhook-id`, `webhook-timestamp`, `webhook-signature` (`v1,<base64>`). Signed content `{id}.{timestamp}.{raw body}`, HMAC-SHA256 with the base64-decoded secret after `whsec_`. Reject timestamps older than 5 minutes. Use raw body, constant-time compare. SDK helper: `client.webhooks.unwrap(rawBody, {headers})` reading `LINQ_WEBHOOK_SECRET`.
- At-least-once delivery: dedupe on `event_id`. Answer 200 within 10 seconds (do work after). Retries for 1 hour. Static source IP `54.157.59.12` (still verify signatures). No redirects on the target URL (register the final URL, include `?version=2026-02-03`, see doc).
- Payload shape depends on version: `2026-02-03` uses `data.parts`; `2025-01-01` uses `data.message.parts`. Pin the version.
- Events used: `message.received`, `message.delivered`, `poll.vote.added`, `poll.vote.removed`, `poll.updated`, `payment.succeeded`, `chat.created`, `participant.added` (exact names: **VERIFY** with `GET /v3/webhook-events`).

### Sandbox gotchas (https://help.linqapp.com/linq-sandbox , https://linqapp.com/hackathon)
1. **Inbound-first.** You can only message numbers that have texted your line. Otherwise `403 {code: 2008, "Recipient not allowed"}`.
2. **Groups: every participant must have texted the line first** or the whole request fails. Applies to adding participants too. JOIN design covers this.
3. **First message of a new chat must not contain links, `reply_to`, or effects.** Send links/effects as a follow-up.
4. A poll cannot be the first message of a chat, and has no title. Send the question as text first. Options are add-only.
5. **Rate limit:** sandbox 30 messages/min account-wide (all lines) and 7,000/day (reset midnight UTC); per sender-recipient pair 30 per 60 s. 429 with `Retry-After` (code 1007). Queue sends.
6. Same `from` + `to` reuses the existing chat. A group with a `display_name` is excluded from that matching, so name each game's group.
7. Hackathon sandbox: up to 100 contacts; number active **7 days from assignment**; webhooks are removed shortly before expiry; after expiry the token returns 401. Ask Linq at the venue about extension (**VERIFY**).
8. Polls, effects, `agentpay` cards are **iMessage only**. Android recipients (SMS/RCS) won't get them. Use iPhones for the demo.
9. Payment requests need `charges_enabled` on a connected Stripe account via the Linq dashboard (`https://zero.linqapp.com/organization/payments`), else `403`. Stripe onboarding asks for business details and a bank account (**VERIFY** you can complete this; see fallback).
10. A new `agentpay` card experience may need `GET /v3/experiences` to confirm it is enabled for the account (**VERIFY**).

### Payment fallback if Stripe via Linq is not available
- Label it clearly in the UI and the README: "Payments: demo mode". Treasurer still creates the same internal `payments` rows, the dashboard shows `MOCK` on the payment card, and an admin button marks it paid. Never claim real money moved. Do not pretend an Apple Pay payment happened.
- Or ask Linq staff for a test-mode route (**VERIFY**).

## Nebius Token Factory (Power-Up: "Run it on open models") — HOT PATH
- What wins (sponsor brief): open-weight models doing load-bearing work on the hottest user-facing loop. For us that is **sub-2s Linq iMessage replies**: Conductor and Interviewer text replies run on Nebius first, OpenAI only as fallback. Vision on photos stays on Nebius too.
- Account: each builder makes their own at https://dev.nebius.com/token-factory and pays their own usage this week (prize is credits only, no per-builder credits).
- Base URL `https://api.tokenfactory.nebius.com/v1` (OpenAI-compatible). Env: `NEBIUS_API_KEY`, `NEBIUS_BASE_URL`, `NEBIUS_MODEL_ID` (fast text model, hot path), `NEBIUS_VISION_MODEL` (vision). Pick both ids from the **live** Token Factory catalogue in the dashboard, never from old examples (retired ids are a disqualifier).
- Starter: https://github.com/nerdconf/shipmas-starter/tree/main/nebius-open (`nebius-open/ts`, Next 15 / Node 22.18+) has `<NebiusModelBadge />` and `renderNebiusBadgeHtml()`. Use it or match its output.
- Runtime proof (judges check in 30 s): a live `NebiusModelBadge` showing `model-id | latency ms | tok/s` taken from each real completion, visible on `/live` and in API responses. Never hardcode or fake the badge (disqualifier).
- Tracked signals: public repo URL, verified Nebius base URL, `NEBIUS_MODEL_ID`, runtime latency ms, tokens/sec, real token usage (checked after close). Dead config with zero usage is a disqualifier.
- Vision: send `image_url` content parts to `/chat/completions`. Docs: https://docs.tokenfactory.nebius.com/api-reference/examples/vision-capabilities
- Latency budget: reply text must come back in < 2 s p50. Keep prompts short, `max_tokens` ~120, stream if needed, timeout 4 s then fall back to OpenAI and record `provider: "openai-fallback"` in telemetry.

## OpenAI
- Docs: https://platform.openai.com/docs . Use for Conductor wording, Gift Scout, transcription of voice notes (`POST /v1/audio/transcriptions`, https://platform.openai.com/docs/api-reference/audio). Model ids go in env vars; choose from the dashboard at the venue (**VERIFY**).
- Nebius vision does **not** handle audio, so voice notes go to OpenAI transcription first.

## Luxor Agent Cloud (Power-Up: Gift Scout gets its own computer)
- What: cloud sandboxes (small Linux VMs) that agents drive. Docs: https://luxor.ai/docs/sandbox/sdk , sessions https://luxor.ai/docs/sandbox/sessions , keys https://luxor.ai/docs/account/api-keys
- SDK: `npm install @luxorai/sandbox`; `new LuxorSandbox()` reads `LUXOR_API_KEY` (must start `lx_`). Default base URL `https://api.luxor.ai`.
- Use: `const s = await sandbox.create({ cpuCores: 2, memoryMb: 4096, allowOutbound: true, maxDurationMs: 600000, metadata: { app: "santa-protocol" } })`, write a headless Playwright script with the file ops, `s.exec("node", { args: ["search.js"] })`, read JSON back, then terminate the session. Default lifetime is 30 min if no max duration is set.
- Don't pass long-lived secrets through `env` (the docs say env is plaintext).
- Cost: needs a card on file to unlock $100 of credits. Riyansh adds the card himself only after checking the price. Until `LUXOR_API_KEY` is set, Gift Scout uses its plain LLM list.
- Power-Up proof: log the session id, the shop URLs it opened and a screenshot taken inside the sandbox; name the code path (`lib/agents/giftscout/luxor/`) in the README.

## Shelled AI (optional, only if Mann builds a real slice in Shelled) (Power-Up: "Build with Shelled")
- Shelled is a **build tool**, not an API: an agent team (Omni routes to Architect, Coder, Tester, Reviewer, Deployer) at https://app.shelled.ai , marketing at https://shelled.com and https://shelled.ai/harness . No developer API docs found.
- Requirements from the rules: **build proof** plus a **private 3-line feedback note** (what worked, what broke). Exact proof format: **VERIFY at venue / in the app**.
- Plan: use Shelled for one real slice of the build (suggest W5 web or a test-writing task), capture screenshots of the plan, ticket list and the resulting PR/preview, and keep 3 lines of notes as you go.

## Supabase
- Docs https://supabase.com/docs . Use the service role key server-side only. Env names in `.env.example`. Realtime can power the live dashboard (**VERIFY** it is on for the tables).

## Vercel
- Next.js App Router route handlers for webhooks. Cron via `vercel.json` (https://vercel.com/docs/cron-jobs). Webhook target must be the final public HTTPS URL with no redirects. Free plan function timeout: keep handlers fast and respond 200 first.

## Merry Shipmas app
- Rules https://merryshipmas.com/rules . App https://app.merryshipmas.com . Chat https://merryshipmas.com/chat . Tester link for the 2/2/1 gate is inside the app.
