# Santa Protocol product specification

Santa Protocol is Secret Santa run entirely over ordinary text messages. There is no app install and no sign-up. The core loop works as plain text on SMS, RCS and iMessage; provider-specific groups, polls, effects and cards are progressive enhancements only. No AI call is required for the core loop.

## Roles and entry

- A host texts `JOIN`. If they are not already hosting an active game, the app creates an `OPEN` game with a six-character code from an alphabet excluding `0/O/1/I` (32-character alphabet), asks their name, then gives them the join instructions, invite link and private live-board link.
- A number may host at most three unfinished games. A bare `JOIN` from an existing host returns the existing game code and host help; it never creates a duplicate.
- A guest texts `JOIN <CODE>`. Unknown, finished or unavailable codes produce a clear refusal with no side effects. Valid `OPEN` games accept joins up to the player cap (default 30), ask the guest's name, and re-activate a player who previously left while the game is still open.
- Unrecognised text from a number with no active games never creates a game. It receives at most one short help reply per number per hour.
- A number can participate in several games. Direct messages route to the most recently interacted game unless the text contains a valid code for one of their games. Ambiguous commands ask once which game the sender means and remember the answer.

## Commands

Commands are case-insensitive, punctuation-tolerant and British English in tone. Copy is at most two sentences per bubble, at most one approved emoji (`🎅 🎁 🤫 ✅ 🎄`), no markdown, and long replies end with how to get help or leave. The authoritative table is [`COMMANDS.md`](COMMANDS.md).

Anyone: `HELP`, `STOP`, `START`/`UNSTOP`, `LEAVE`, `NAME <name>`, `WISH <text>`, `WISHES`/`MY LIST`, `CLEAR WISHES`, `PLAYERS`/`WHO`, `STATUS`, `DELETE ME`.

Host only: `BUDGET <amount>`, `DATE <date phrase>`, `EXCLUDE <name> <name>`/`COUPLE <name> <name>`, `INCLUDE <name> <name>`, `KICK <name>`, `REMIND`, `DRAW` (including `GO`, `START THE DRAW`, `go ahead`, `let's go`, `we're ready`), `REOPEN` before any assignment DM is sent, `CANCEL` followed by `YES` within 10 minutes, `RENAME GAME <name>`, `CLOSE`, and `SHOW PAIRS` after finish.

Unknown free text uses this order: deterministic synonyms/fuzzy matching; optional constrained AI intent classification returning fixed JSON; wishlist capture when a wishlist prompt is open; otherwise short role-appropriate help. Unmatched phrases are logged only redacted.

### Media wishlist input

A photo or voice note with no body text is treated as a wishlist item when the optional vision/transcription model is configured. Photos are described in at most 20 words; voice notes are transcribed. Text plus media always uses the text. If AI or media fetching is unavailable, the sender gets a polite typed-text fallback and the game still works.

### STOP semantics

`STOP` is a global messaging opt-out, distinct from `LEAVE`. It does not rewrite membership immediately; if the person texts `START` before the draw they remain in the game. If they are still opted out when names are drawn, they cannot receive an assignment and are removed from that game before assignments are made. No non-compliance message is sent while opted out.

## Lifecycle

`OPEN -> DRAWN -> FINISHED`, with `CANCELLED` reachable from `OPEN` or `DRAWN`.

- `OPEN`: joining, naming, wishlists, budget, date and exclusions. The host is told exactly what is missing if they try to draw too early.
- `DRAW`: conditional transition, deterministic seeded matchmaker, exclusion-aware, no self-draw, preferably one cycle, assignments inserted once. Each giver gets one private DM with receiver name, budget, wishlist state and exchange date. Everyone receives a broadcast that names are drawn. Real provider groups are attempted only when supported and within capability limits; otherwise fan-out DMs are used. Late joins are refused.
- `DRAWN`: receiver wishlist updates are forwarded only to their giver. Givers can ask for gift ideas. Host budget/date changes are broadcast. The Guardian screens every outbound message.
- `FINISHED`: host `CLOSE`, seven days after the exchange date, or sixty days after the draw if no date. Retention then applies. `SHOW PAIRS` is a host-only toggle after finish; pair visibility is hidden by default.
- Nudges: host reminder once after 48 h with fewer than three players; player name reminder once after 24 h. Nudges are scheduled jobs, never direct webhook side effects.

Payments/pots, budget voting/polls, Treasurer money handling and reveal theatrics are experimental legacy ideas and fully inert behind `FEATURE_POT_PAYMENTS=false` and `FEATURE_BUDGET_VOTE=false` by default. They never block a draw or move money in the default product. Some payment rows may be displayed on a live board only if the payments flag is explicitly enabled; no payment sending flow exists in the default engine.

Currency is inferred from the host handle country code (`+44` GBP, `+1` USD, `+353` EUR, `+61` AUD, `+64` NZD, `+91` INR, `+27` ZAR, `+65` SGD, otherwise USD) and can be overridden by an explicit currency symbol/code in `BUDGET`.

## Messaging

`lib/messaging` is the vendor-neutral core. Providers expose capabilities, text sending, optional groups/polls, webhook verification and inbound normalisation. Adapters: Linq, Twilio, fake and console. Selection is `MESSAGING_PROVIDER=linq|twilio|fake|console`; production fails closed if it is missing or unsupported.

All outbound flow is Guardian -> durable outbox -> atomic claim -> provider send -> sent/failed with exponential backoff (maximum 8 attempts). Rate limiting uses atomic database counters/windows, not instance memory. Group semantics are hidden behind `broadcast(game, text)` and `dm(player, text)`; unsupported groups fan out as direct texts. Native group creation is progressive enhancement only and falls back to direct fan-out if it dead-letters.

## Jobs and concurrency

Webhooks verify, atomically dedupe, insert `inbound_jobs`, acknowledge within two seconds, then process asynchronously with `after()`. `/api/jobs/run` claims due inbound, outbound and scheduled work with database concurrency guarantees and processes a bounded batch. Cron and the GitHub ticker are backstops; accepted webhooks opportunistically run a small batch so traffic self-heals.

Game mutations use conditional updates plus `games.version`; draw/reopen critical sections use Postgres RPC transactions when available. Handles lookup is indexed and uses the joined membership RPC in migrated production databases.

## Web surfaces

- `/`: light paper/red visual identity; copy says text messages on iPhone and Android, not iMessage-only. Android/iOS-compatible `sms:` links, copy fallback, opt-in disclosure, real database counters, privacy/terms links.
- `/j/<CODE>`: game name/count/open state and join instructions, never player names.
- `/live/<CODE>?k=<viewer_token>`: Elf Workshop preserved, random 128-bit token required and stored hashed, first names/counts only, no handles/UUIDs/DM text/AI descriptions/pairs before the host explicitly enables finished pairs. `/live` without a token is clearly labelled demo. Unknown code and wrong token use the same not-found response.
- `/privacy`, `/terms`, `/how-it-works`: product-specific plain-English pages using env-driven operator contact placeholders.
- `/admin`: operator-only, rate-limited, origin-checked, no unnecessary PII, queue/provider health, retention control and failed-job retry control.
- Sponsor surfaces, tracking, public AI telemetry, Luxor demo and hackathon coordination files are removed.

## Privacy and retention

Handles are normalised. Global opt-outs are keyed by salted hashes and checked before every send. `HELP` includes programme name, message/data-rate warning, STOP wording and contact email. `DELETE ME` erases personal data after the sender leaves active games. Thirty days after finish/cancel, personal content and identifiers are scrubbed while aggregate counts may remain. Operational webhook/inbound rows older than thirty days are purged. Sent/dead outbox rows older than thirty days are purged; non-terminal rows are retained rather than silently dropping legally required or game-critical sends. Logs never contain full handles, wish text or AI photo descriptions.

## AI

AI is optional and vendor-neutral through `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_VISION_MODEL` and `AI_TRANSCRIBE_MODEL`. With no key, deterministic behaviour is complete. Implemented uses are constrained intent classification, gift ideas, private photo descriptions and voice transcription. Hard timeouts, token/cost caps and at most one retry apply; AI is never on the webhook acknowledgement path. Deterministic wishlist capture is the primary path; freeform deterministic capture remains the fallback when AI structuring is unavailable.


## Optional AI media and wishlist structuring

AI is never required. When configured, media understanding is limited to provider-controlled or explicitly allowlisted HTTPS media hosts, and senders with no active game never trigger it. Wishlist structuring can tighten messy free-text wishes, but deterministic capture is always the fallback.
