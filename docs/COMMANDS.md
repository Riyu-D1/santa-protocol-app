# Text commands

Everything in Santa Protocol happens by text message. Commands are case-insensitive, work on every messaging provider, and anything free-form falls back to a plain-language reply — nobody is punished for typing "how does this work?".

## Joining

| You text | What happens |
| --- | --- |
| `JOIN` | Starts a new game and makes you the host. You get a 4-letter code like `ABCD` to share. |
| `JOIN ABCD` | Joins the game with that code. |
| `JOIN` (when a friend just invited you) | If you have a pending invite or recently opened the invite link, you join that game instead of starting your own. Otherwise Santa asks: "Start a new game or join a friend's? Reply NEW or the 4-letter code." |
| `NEW` | Starts a new game — for when you meant to host, not join. |

## Host commands

| You text | What happens |
| --- | --- |
| `START` | Closes joining and starts the budget poll once 3 or more players are in. Also happens automatically when everyone has joined. |
| `STATUS` | Who has joined, whether the poll is open, and what happens next. |
| `REMIND` | Nudges anyone who has not voted or answered yet. One nudge per person per day at most. |
| `BUDGET 20` | Sets a custom budget amount instead of the presets. Currency follows the players' country codes. |
| `DATE 12 Dec` | Sets the exchange date, used for the reminder schedule. |
| `EXCLUDE Sam & Alex` | Sam and Alex will not draw each other. Use for couples or last year's pairs. |
| `DEADLINE Friday` | Sets a join deadline. |
| `CANCEL` | Cancels the game and lets everyone know. Only the host can do this. |
| `HELP` | Lists these commands in the chat. |

## Player commands

| You text | What happens |
| --- | --- |
| `WISHLIST size M, loves vinyl` | Adds to your wishlist. Your Santa (the person who drew you) sees it; nobody else does. |
| `ASK my giftee: what size?` | Sends an anonymous question to the person you are buying for, relayed with no names. |
| `IDEAS` | Fresh gift ideas within budget, based on your giftee's wishlist. |
| `BOUGHT` | Marks your gift as bought ✅. The host sees progress, never details. |
| `LEAVE` | Leaves the game. Before the draw this is fine and the game carries on; after the draw Santa warns you someone is counting on you. |
| `HELP` | What you can do right now, in plain language. |

## Privacy commands — always honoured, everywhere

| You text | What happens |
| --- | --- |
| `STOP`, `UNSUBSCRIBE`, `END`, `QUIT`, `CANCEL`, `STOPALL` | We never text you again, from any game. One confirmation, then silence. |
| `START`, `UNSTOP` | Opts you back in. |
| `HELP` | Who we are, what this is, and how to stop. |
| `DELETE ME` | Erases your personal data: number, name, wishlist, messages. You get one confirmation text and that is the last you hear from us. |

## Tone rules the app follows

- Messages read like a friendly person texting, not a robot: short, warm, no jargon.
- The first message anyone ever gets says who we are and ends with "Reply STOP to opt out".
- The group never sees matches, wishlists or votes-by-name. Only first names are ever shown, on the live board too.
