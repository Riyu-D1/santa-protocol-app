# Santa Protocol public product specification

Santa Protocol is Secret Santa run entirely over ordinary text messages. There is no app install and no sign-up. The core loop must work on SMS, RCS and iMessage; provider-specific groups, polls, effects and cards are progressive enhancements only. No AI call is required for the core loop.

## Roles and entry

- A host texts `JOIN`. If they do not already host an active game, the app creates an `OPEN` game with a six-character code from an alphabet excluding `0/O/1/I` (at least 30^6 combinations), asks their name, then gives them the join instructions and private live-board link.
- A number may host at most three unfinished games. A bare `JOIN` from an existing host returns the existing game code and host help; it never creates a duplicate.
- A guest texts `JOIN <CODE>`. Unknown, finished or unavailable codes produce a clear refusal with no side effects. Valid `OPEN` games accept joins up to the player cap (default 30), ask the guest's name, and re-activate a player who previously left while the game is still open.
- Unrecognised text from a number with no active games never creates a game. It receives at most one short help reply per number per hour.
- A number can participate in several games. Direct messages route to the most recently interacted game unless the text contains a valid code. Ambiguous commands ask once which game the sender means.

## Commands

Commands are case-insensitive, punctuation-tolerant and British English in tone. Copy is at most two sentences per bubble, at most one approved emoji (`🎅 🎁 🤫 ✅ 🎄`), no markdown, and long replies end with how to get help or leave.

Anyone: `HELP`, `STOP`, `START`/`UNSTOP`, `LEAVE`, `NAME <name>`, `WISH <text>`, `WISHES`/`MY LIST`, `CLEAR WISHES`, `PLAYERS`/`WHO`, `STATUS`, `DELETE ME`.

Host only: `BUDGET <amount>`, `DATE <date phrase>`, `EXCLUDE <name> <name>`/`COUPLE <name> <name>`, `INCLUDE <name> <name>`, `KICK <name>`, `REMIND`, `DRAW` (including `GO`, `START THE DRAW`, `go ahead`, `let's go`, `we're ready`), `REOPEN` before any assignment DM is sent, `CANCEL` followed by `YES` within 10 minutes, `RENAME GAME <name>`, and `CLOSE` after the exchange.

Unknown free text uses this order: deterministic synonyms/fuzzy matching, optional constrained AI intent classification returning fixed JSON, wishlist capture when a wishlist prompt is open, otherwise short role-appropriate help. Unmatched phrases are logged only redacted.

## Lifecycle

`OPEN -> DRAWN -> FINISHED`, with `CANCELLED` reachable from `OPEN` or `DRAWN`.

- `OPEN`: joining, naming, wishlists, budget, date and exclusions. The host is told exactly what is missing if they try to draw too early.
- `DRAW`: conditional transition, deterministic seeded matchmaker, exclusion-aware, no self-draw, preferably one cycle, assignments inserted once. Each giver gets one private DM with receiver name, budget, wishlist state and exchange date. Everyone receives a broadcast that names are drawn. Real provider groups are used only when supported and reachable; otherwise fan-out DMs are used. Late joins are refused.
- `DRAWN`: receiver wishlist updates are forwarded only to their giver. Givers can ask for gift ideas. Host budget/date changes are broadcast. The Guardian screens every outbound message.
- `FINISHED`: host `CLOSE`, seven days after the exchange date, or sixty days after the draw if no date. Retention then applies.
- Nudges: host reminder once after 48 h with fewer than three players; player name reminder once after 24 h. Nudges are scheduled jobs, never direct webhook side effects.

Payments/pots, budget voting/polls, Treasurer and reveal theatrics are experimental and fully inert behind `FEATURE_POT_PAYMENTS=false` and `FEATURE_BUDGET_VOTE=false` by default. They must never block a draw or money-move in the default product.

Currency is inferred from the host handle country code (`+44` GBP, `+1` USD, `+353` EUR, `+61` AUD, `+64` NZD, `+91` INR, `+27` ZAR, `+65` SGD, otherwise USD) and can be overridden by an explicit currency symbol/code in `BUDGET`.

## Messaging

`lib/messaging` is the vendor-neutral core. Providers expose capabilities, text sending, optional groups/polls, webhook verification and inbound normalisation. Required adapters: Linq, Twilio, fake, console. Selection is `MESSAGING_PROVIDER=linq|twilio|fake|console`.

All outbound flow is Guardian -> durable outbox -> atomic claim -> provider send -> sent/failed with exponential backoff. Rate limiting uses atomic database counters/windows, not instance memory. Group semantics are hidden behind `broadcast(game, text)` and `dm(player, text)`; unsupported groups fan out as direct texts.

## Jobs and concurrency

Webhooks verify, atomically dedupe, insert `inbound_jobs`, acknowledge within two seconds, then process asynchronously. `/api/jobs/run` claims due inbound, outbound and scheduled work with database concurrency guarantees and processes a bounded batch. Cron and the GitHub ticker are backstops only; webhooks opportunistically sweep their own game.

Game mutations use conditional updates plus `games.version` or a Postgres advisory lock. Handles lookup is indexed and direct, not a loop over games.

## Web surfaces

- `/`: existing light paper/red visual identity; copy says text messages on iPhone and Android, not iMessage-only. Android/iOS-compatible `sms:` links, copy fallback, opt-in disclosure, real database counters, privacy/terms links.
- `/j/<CODE>`: game name/count/open state and join instructions, never player names.
- `/live/<CODE>?k=<viewer_token>`: Elf Workshop preserved, token required, first names/counts only, no handles/UUIDs/DM text/AI descriptions/pairs. `/live` without a token is clearly labelled demo.
- `/privacy`, `/terms`, `/how-it-works`: product-specific plain-English pages using env-driven operator contact placeholders.
- `/admin`: operator-only, rate-limited, origin-checked, no unnecessary PII, queue/provider health and retention controls.
- Sponsor surfaces, tracking, public AI telemetry, Luxor demo and hackathon coordination files are removed.

## Privacy and retention

Handles are normalised. Global opt-outs are keyed by salted hashes and checked before every send. `HELP` includes programme name, message/data-rate warning, STOP wording and contact email. `DELETE ME` erases personal data after the sender leaves active games. Thirty days after finish/cancel, personal content and identifiers are scrubbed while aggregate counts may remain. Operational rows older than thirty days are purged. Logs never contain full handles, wish text or AI photo descriptions.

## AI

AI is optional and vendor-neutral through `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_VISION_MODEL` and `AI_TRANSCRIBE_MODEL`. With no key, deterministic behaviour must be complete. Uses are constrained intent classification, wishlist structuring, gift ideas, private photo descriptions and transcription. Hard timeouts and one retry maximum; AI is never on the webhook acknowledgement path.
