# CONTRACTS (spec as prose and tables, not code)

The single source of truth for all windows of both builders. W0 (Part A) turns this into TypeScript types and SQL migrations. Change it only by a `contracts:` PR from W0; see TEAM.md for how to propose a change. Contract freeze: 11:00.

**Owners:** Part A (Riyansh) = W0, W1, W2. Part B (Mann (manm15)) = W3, W4, W5.

## 1. Core idea
One Linq line (the Santa line). People text `JOIN <CODE>` to it (inbound-first satisfies the sandbox rule). A **game** is one Secret Santa round tied to one iMessage **group chat** plus a **private DM** per player. Every outbound message passes `outbound.send()`, which calls the Guardian first.

## 2. Data model (Postgres / Supabase)
All ids are uuid unless noted. All tables have `created_at`, `updated_at`.

| Table | Fields | Notes |
|---|---|---|
| `games` | id, code (short, unique, e.g. 4 letters), name, organiser_player_id, state (see 5), budget_minor (int, GBP pence or USD cents; see APIS for currency), currency, exchange_date, join_deadline, group_chat_id (Linq chat id, nullable), budget_poll_message_id (nullable), rules_json (exclusions config, allow_couples_rule), is_demo (bool), ref_code (text, unique, random and unguessable, generated on create), referred_by_game_id (uuid, nullable, FK to games.id) | one row per round. `ref_code` is what share links carry; `referred_by_game_id` is the game whose share link this game came from (see 9) |
| `players` | id, game_id, handle (E.164 or email, unique per game), display_name, dm_chat_id (Linq chat id), state (see 5), consented_at, is_outside_user (bool, default true; false for builders/team/testers), joined_via (`sms_link`/`manual`) | `handle` is private data: never log in full on the dashboard (mask) |
| `exclusions` | id, game_id, player_a, player_b, reason (`couple`/`sibling`/`manual`) | symmetric: neither may draw the other |
| `assignments` | id, game_id, giver_id, receiver_id, drawn_at, seed | **secret**. Only Matchmaker, Interviewer, Treasurer, Santa and Guardian read it, via db helpers. Dashboard sees counts only, never pairs (until reveal) |
| `wishes` | id, game_id, player_id (whose wish), likes (text[]), dislikes (text[]), sizes_json, notes, source (`text`/`photo`/`voice`), raw_ref (message id), vision_summary (nullable), created_at | what the receiver wants |
| `gift_ideas` | id, game_id, receiver_id, giver_id, title, why, est_price_minor, currency, url (nullable), source (`llm`/`search`), is_mock (bool) | |
| `payments` | id, game_id, player_id (payer), purpose (`pot`/`gift`), amount_minor, currency, linq_payment_request_id, checkout_url, status (`requested`/`succeeded`/`canceled`/`expired`/`failed`), card_message_id (nullable), paid_at | one per player for the pot in the happy path |
| `agentcards` | id, game_id, player_id, linq_payment_id, cap_minor, status, created_at | stretch |
| `messages` | id, game_id, player_id (nullable), chat_id, direction (`in`/`out`), linq_message_id, kind (`text`/`media`/`poll`/`card`/`effect`), body_redacted, agent (`conductor`...`santa`/`system`), guardian_verdict (`allowed`/`blocked`/`rewritten`/`na`), created_at | dashboard feed |
| `guardian_events` | id, game_id, intended_chat_id, intended_text_hash, intended_text_redacted, rule_id, verdict, reason, created_at | shows blocks on the dashboard; store redacted text only |
| `webhook_events` | event_id (text, PK), message_id (text, nullable, unique), type, received_at, processed_at, status (`received`/`processed`/`failed`/`duplicate`) | dedupe table (Linq at-least-once), see 9 |
| `polls` | id, game_id, purpose (`budget`/`date`/`theme`), linq_message_id, options_json ([{option_id, text, votes}]), closes_at, result_option_id (nullable) | |
| `outbox` | id, game_id, chat_id, payload_json, not_before, status (`queued`/`sent`/`failed`), attempts, idempotency_key (unique) | rate-limit queue |
| `agent_runs` | id, game_id, agent, input_ref, output_summary, model, latency_ms, error | for the dashboard and debugging |

## 3. Event types (internal bus, in-process)
Normalised from Linq webhooks by W1 (`lib/linq/normalise`). Agents consume these.

| Event | Payload (fields) | Produced by | Consumed by |
|---|---|---|---|
| `player.joined` | game_id, player_id | W1 (JOIN text) | Conductor, Interviewer (opt-in DM) |
| `player.dm` | game_id, player_id, chat_id, text, media[] (url, mime, kind) | W1 | Interviewer, Conductor |
| `group.message` | game_id, chat_id, sender_player_id, text | W1 | Conductor |
| `poll.vote` | game_id, poll_id, option_id, player_id, op (add/remove) | W1 | Conductor |
| `game.locked` | game_id | Conductor | Matchmaker |
| `game.drawn` | game_id | Matchmaker | Interviewer, Conductor |
| `wish.updated` | game_id, player_id | Interviewer | Gift Scout |
| `payment.succeeded` | game_id, player_id, payment_id | W1 (webhook) | Treasurer, Conductor |
| `game.ready_to_reveal` | game_id | Conductor/Treasurer | Santa |
| `game.revealed` | game_id | Santa | Conductor |

## 4. Function signatures between agents (names and shapes)
The real types are generated by W0. Shapes below are binding.

| Module | Owner | Function | Input | Output | Notes |
|---|---|---|---|---|---|
| `lib/agents/matchmaker` | A / W2 | `draw` | players[ids], exclusions[pairs], seed? | `{pairs: [{giver, receiver}], seed}` or error `NO_VALID_DRAW` | pure, deterministic for a given seed, no one draws themselves, honours exclusions, single big cycle optional |
| `lib/guardian` | A / W2 | `checkOutbound` | `{gameId, chatId, chatKind: 'group'|'dm', recipientPlayerIds[], text, attachments?, agent}` + `GuardianContext` (names, nicknames, handles, assignments for this game) | `{verdict: 'allow'|'block'|'rewrite', ruleId, reason, safeText?}` | pure, no network, no LLM. Rules in 6 |
| `lib/linq/outbound` | A / W1 | `send` | `OutboundIntent` {gameId, chatId, parts[], effect?, experience? (e.g. agentpay card), idempotencyKey, agent} | `{status: 'sent'|'queued'|'blocked', messageId?}` | calls Guardian, then queue, then Linq. The only way any agent sends |
| `lib/linq/groups` | A / W1 | `createGameChat` | gameId, playerIds[], openingText | chatId | first message: no links, no effects (Linq rule) |
| `lib/linq/polls` | A / W1 | `createPoll` | chatId, question text, options[] | `{messageId, optionIds[]}` | question is a separate text message first (polls have no title field) |
| `lib/agents/conductor` | A / W1 | `handleEvent` | event | void | state machine in 5 |
| `lib/agents/santa` | A / W1 | `reveal` | gameId | void | sequence: tease, reveal DMs, confetti in group |
| `lib/agents/interviewer` | B / W3 | `startInterview` | gameId, playerId | void | sends that player a private DM asking about THEIR OWN wishes (likes, dislikes, sizes, no-gos). Never mentions who has who |
| `lib/agents/interviewer` | B / W3 | `handleDm` | gameId, playerId, text, media[] | `WishProfile` | media goes to `lib/ai` vision/transcribe |
| `lib/ai` | B / W3 | `describeImage` | url or base64, prompt | `{summary, tags[]}` | Nebius vision |
| `lib/ai` | B / W3 | `reply` | `{system, messages[], maxTokens?}` | `{text, telemetry: {provider: "nebius" \| "openai-fallback", model, latencyMs, tokensPerSec, promptTokens, completionTokens, at}}` | Nebius `NEBIUS_MODEL_ID` first (4 s timeout), OpenAI fallback. Every call records telemetry. |
| `lib/ai` | B / W3 | `lastTelemetry` | `n` | `Telemetry[]` (newest first) | backs `GET /api/ai/telemetry` (W3 owns `app/api/ai/`) for the live badge |
| `lib/ai` | B / W3 | `transcribe` | audio url | text | OpenAI transcription |
| `lib/agents/giftscout` | B / W3 | `suggest` | gameId, giverId | `GiftIdea[]` (3 to 5) | uses receiver's wishes, budget cap |
| `lib/agents/treasurer` | B / W4 | `requestPot` | gameId | `Payment[]` | one payment request per player; sends card |
| `lib/agents/treasurer` | B / W4 | `onPaymentSucceeded` | payment event | void | marks paid, tells Conductor when all are paid |
| `lib/db` | A / W0 | typed helpers per table | - | - | only way to touch the DB |

## 5. State machines
**Game:** `DRAFT -> OPEN (people joining) -> POLLING (budget/date poll running) -> LOCKED (poll closed, no more joins) -> DRAWN -> INTERVIEWING (wishes) -> COLLECTING (pot payments) -> READY (all paid or deadline) -> REVEALED -> CLOSED`. Backwards moves are not allowed. `DEMO` games may be fast-forwarded by `/api/demo/advance` (demo mode only).

**Player:** `JOINED -> CONSENTED (said yes to being messaged) -> INTERVIEWED -> PAID -> REVEALED`. `LEFT` reachable from any state (text STOP or LEAVE).

**Payment:** `requested -> succeeded | canceled | expired | failed`.

## 6. Guardian rules (deterministic)
IDs are stable so tests and the dashboard can cite them.

| Rule | Meaning |
|---|---|
| G1 | A group chat message may never contain an assignment pair (giver and receiver names/handles/nicknames within one sentence). |
| G2 | A DM to player X may only name X's own receiver. It may never name anyone else's receiver, nor X's giver. |
| G3 | A DM to X may not contain the sentence pattern "X's Santa is ..." or any giver name for X. |
| G4 | Any LLM-generated text is scanned after generation. Any outbound text containing names of two people who are paired is blocked in groups. |
| G5 | Wish details from receiver R may only go to R's giver (and R). Never to the group before reveal. |
| G6 | Before `REVEALED`, effects `slam`, `confetti`, `fireworks` etc. are allowed, but the reveal message itself is only allowed from `santa` agent. |
| G7 | Fail closed: if the Guardian errors or lacks context, block and log. |
Matching is case-insensitive, handles diacritics, nicknames from `players.display_name` splits, and E.164 handle digits. Verdict `rewrite` replaces names with "your person" / "your Santa".

## 7. API routes
| Route | Method | Owner | Purpose |
|---|---|---|---|
| `/api/linq/webhook` | POST | A / W1 | signed Linq webhook; verify, dedupe by event_id (webhook-id header), normalise, 200 fast |
| `/api/cron/tick` | GET | A / W1 | deadlines, poll close, nudges. Requires `CRON_SECRET` |
| `/api/demo/advance` | POST | A / W1 | fast-forward game state (`DEMO_MODE`) |
| `/api/demo/leak` | POST | A / W2 | triggers a deliberate leak attempt to show the Guardian blocking it (`DEMO_MODE`) |
| `/api/health` | GET | A / W0 | health check |
| `/api/payments/webhook-reconcile` | POST | B / W4 | internal helper to re-fetch payment status |
| `/api/dashboard/state?game=<code>` | GET | B / W5 | masked state for the dashboard (counts, feed, blocks, payments) |
| `/api/dashboard/stream` | GET | B / W5 | SSE or short-poll feed |
| `/api/join-info` | GET | B / W5 | returns join number + current open game code for the landing page |
| `/api/demo/start` | POST | B / W5 (calls others) | creates a demo game (`ADMIN_TOKEN`, `DEMO_MODE`) |
| `/` | page | B / W5 | public landing + JOIN link/QR (under `app/(site)/`) |
| `/live` | page | B / W5 | public read-only live view (masked) so judges can watch |
| `/admin` | page | B / W5 | controls behind `ADMIN_TOKEN` (not required for judging) |

## 8. Conventions
- Money in minor units with a currency code. Linq payment requests: only `usd` supported (verify), so the game currency is USD unless the fallback is used.
- Every outbound has an `idempotencyKey` (`game:<id>:<agent>:<purpose>:<player or chat>`).
- Logs never contain full phone numbers or full message text from DMs.
- Time is stored UTC, shown in the user's timezone.
- Anything simulated is labelled `MOCK`.
- Message wording follows the tone and format rules in DESIGN.md.

## 9. Added for development (Sat 12 Dec): dedupe and share hook
Both ideas are borrowed from Mann's specs (Cracker Court for dedupe, ElfArcade for the share loop). If a field or route here is missing from section 2 or 7, section 9 wins until W0 merges it.

### 9a. Webhook dedupe and idempotency (must-have, W1)
Cracker Court's rule: "Store each event's idempotency key (the provider's event or message id) with a uniqueness constraint. If the key already exists, acknowledge and drop the event. Processing must be safe to retry: phase transitions check the current phase before applying."
- **Key:** the webhook event id (`webhook-id` header / `event_id`). Also store the Linq message id for inbound messages, with a unique constraint, so the same message delivered under a new event id is still caught. Which id Linq repeats on retry: VERIFY against the sandbox.
- **Claim atomically:** insert the key first. If the insert hits the unique constraint, the event is a repeat: do nothing and return **200** (a non-2xx makes Linq retry again).
- **Repeats change nothing:** no second player row, no second state change, no second reply.
- **Retry-safe processing:** state changes only apply from the expected current state (e.g. JOIN for an existing player in the same game is a no-op; the draw runs once per game). If processing fails after the claim, mark `failed` so it can be retried deliberately, never by a duplicate delivery.
- **Outbound (not covered by Cracker Court's spec; already in this doc):** every send carries `idempotencyKey` (section 8), unique in `outbox`, so a retry or a replayed event never sends the same message twice. Pass the same key to Linq if its API accepts an idempotency key (VERIFY).
- **Test (W1):** deliver the same webhook twice -> one action, one reply, both deliveries answered 200.

### 9b. "Start your own Secret Santa" share hook (after the core loop works)
ElfArcade's loop: "every game link ends in 'beat my score / make one about me', so each player invites the next." Here: after the reveal, each player is invited to start one for their own group.
- **Trigger:** game reaches `REVEALED`. Santa then sends each player one DM (W1).
- **Link:** landing URL with the referral, `<NEXT_PUBLIC_APP_URL>/?ref=<ref_code>`. The landing page turns it into the prefilled `sms:` JOIN link. A raw `sms:` link inside the message is optional; test on iPhone first.
- **Sandbox rule:** never put a link in the first message of a new chat. By the reveal every player has an open DM thread, so this is a follow-up message, which is allowed. Send it as a separate bubble after the reveal DM.
- **Landing `/?ref=<ref_code>` (W5):** look up the game by `ref_code` through `GET /api/join-info?ref=<ref_code>`. If found, show "Started from <game name>'s group" (the game name, never player names or pairs) above the JOIN button. If missing or unknown, show the normal landing page.
- **Recording a referral (W1):** when a new game is created from a JOIN that carries a referral, store `referred_by_game_id`. How the referral reaches the JOIN text (e.g. `JOIN <CODE> <ref_code>`) is decided by W1 with W5 and written in `HANDOFF.md`. If it cannot be carried, count landing visits with `?ref` instead and label the tile "referral visits".
- **Dashboard (W5):** a referrals tile with real counts only: games with `referred_by_game_id` set, and how many distinct source games. Show 0 if 0.
- **Priority:** after the core loop works end-to-end. Never at the cost of the core loop.
