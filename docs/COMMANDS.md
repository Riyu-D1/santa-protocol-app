# Text commands

Commands are case-insensitive and ignore leading/trailing punctuation. The core game works as plain text on SMS, RCS and iMessage. Replies use British English, at most two sentences per bubble, at most one emoji from 🎅 🎁 🤫 ✅ 🎄, no markdown, and long replies end with how to get help or leave.

## Entry

| You text | What happens |
| --- | --- |
| `JOIN` | Starts a new game only when you are not already hosting an active game. You become host, receive a six-character code, and are asked your name. |
| `JOIN <CODE>` | Joins that game when it is `OPEN` and under the player cap. Unknown, finished or closed codes never create a game. |
| unrecognised text with no active game | One short help reply, rate-limited to one per number per hour. It never creates a game. |

A number can take part in several games. Direct messages route to the most recently used game unless the text contains a valid code for one of your games; ambiguous commands ask which game once.

## Anyone

| Command | Meaning |
| --- | --- |
| `HELP` | Programme help, message-rate notice, contact and opt-out instructions. |
| `STOP` | Global opt-out for this number across all games, confirmed with carrier-standard wording. Distinct from `LEAVE`; START before the draw preserves membership, while a still-opted-out player cannot be drawn. |
| `START`, `UNSTOP` | Re-enable texts after STOP. |
| `LEAVE` | Leave the currently routed game only. |
| `NAME <name>` | Set or change your display name. |
| `WISH <text>` | Append text to your wishlist. |
| `WISHES`, `MY LIST` | Show your own wishlist. |
| `CLEAR WISHES` | Clear your own wishlist. |
| `PLAYERS`, `WHO` | Show player count and names only. |
| `STATUS` | Explain the game state and what happens next. |
| `DELETE ME` | Erase this number's data after leaving active games; opt-out suppression survives as a salted hash. |

## Host only

| Command | Meaning |
| --- | --- |
| `BUDGET <amount>` | Set the budget. Explicit symbols/codes override the currency inferred from the host country code. |
| `DATE <date>` | Set or change the exchange date, confirmed back. |
| `EXCLUDE <name> <name>`, `COUPLE <name> <name>` | Add a symmetric exclusion using fuzzy name matching; ambiguous matches are refused. |
| `INCLUDE <name> <name>` | Remove an exclusion. |
| `KICK <name>` | Remove a player before the draw. |
| `REMIND` | Nudge players missing a name or wishlist, at most once per 12 hours. |
| `DRAW`, `GO`, `START THE DRAW`, `go ahead`, `let's go`, `we're ready` | Validate the game and perform the draw. |
| `REOPEN` | Reopen only before any giver has been told their assignment. |
| `CANCEL` then `YES` | Cancel within ten minutes of confirmation. |
| `RENAME GAME <name>` | Rename the game. |
| `CLOSE` | Mark the game finished after the exchange. |
| `SHOW PAIRS` | After `FINISHED`, reveal the pair list only when the host explicitly enables it. Pair visibility is hidden by default. |

Host `DRAW` validation refuses fewer than three named players, unnamed players, or impossible exclusions and replies with what is missing. Guests attempting host-only commands receive a polite refusal.


## Media without body text

A photo or voice note with no body text is interpreted as a wishlist item when the optional AI vision/transcription provider is configured. Photos are reduced to a maximum 20-word description and voice notes are transcribed, then treated as `WISH <text>`. Body text always wins over media. Without AI, the sender is asked to type the wish instead.

## Free text

Free text is handled in this order: deterministic synonym/fuzzy table; optional constrained AI intent classification returning fixed JSON only; wishlist text when a wishlist prompt is open; otherwise role-specific short help. Unmatched phrases are logged redacted, never with phone numbers.
