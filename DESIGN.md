# DESIGN: "North Pole Terminal"

**One direction, decided:** a Nothing-style instrument look in red and white, with Apple-grade restraint in motion and the feel of iMessage on every screen. The landing page is light (snow white, ink, Santa red). The live dashboard is dark (near-black, white type, the same red as a signal). Dot-matrix type (Doto) is used only for the wordmark, numbers, status labels and countdowns. Everything else is a clean grotesque (Geist).

## Why this direction
- **Red and white is the event dress code, and Nothing's own brand red is exactly `#C8102E`** (Nothing brand guidelines). The theme fits without forcing it.
- The product is a team of agents quietly doing serious work (a secret draw, a leak filter, payments). An instrument look says "precise and trustworthy", which suits the Guardian story better than cartoon Christmas.
- Dot-matrix numbers and status labels are memorable and photograph well on a projector, which helps the "do I remember it?" score.
- Apple-style motion (instant response, short springs, nothing bouncy for its own sake) keeps it feeling native next to iMessage, where most of the product actually lives.
- Grok/xAI's stark dark minimalism informs the dark dashboard: hairlines, no shadows, monospace labels.

## Palette
| Token | Hex | Use |
|---|---|---|
| `--red` (Santa / Nothing N-Red) | `#C8102E` | The one accent: signal only (live dot, BLOCKED, primary CTA, reveal) |
| `--red-deep` | `#8E0B20` | Hover/pressed red, red text on light where contrast needs it |
| `--snow` | `#FFFFFF` | Light canvas, text on red |
| `--paper` | `#F4F2EF` | Light section background (warm grey) |
| `--ink` | `#111111` | Light-mode text |
| `--night` | `#0A0A0A` | Dashboard canvas |
| `--night-card` | `#161616` | Dashboard cards |
| `--night-line` | `#2A2A2A` | Hairlines on dark |
| `--grey` | `#6B6B6B` | Secondary text on light |
| `--grey-light` | `#A3A3A3` | Secondary text on dark |
| `--line` | `#E4E1DD` | Hairlines on light |
| `--ok` | `#1F7A4D` | PAID state only (a status, not decoration) |

Rules: **red is a signal, not a fill.** Count red elements on a screen; more than about five means too many. Active/selected controls invert black and white instead of turning red. White text on `#C8102E` passes AA for normal text; check any grey-on-red combination.

## Type (all free, SIL Open Font License, on Google Fonts)
| Role | Font | Link |
|---|---|---|
| Dot-matrix display: wordmark, big numbers, status labels (`BLOCKED`, `PAID`, `LIVE`), countdowns | **Doto** (variable dot-matrix) | https://fonts.google.com/specimen/Doto |
| Everything else: headings, body, buttons | **Geist** | https://fonts.google.com/specimen/Geist |
| Logs, rule ids, timestamps, phone masks | **Geist Mono** | https://fonts.google.com/specimen/Geist+Mono |

- Load with `next/font/google` so fonts are self-hosted and there's no layout shift.
- Doto: uppercase, tracking 0, line-height about 0.95. Never for paragraphs.
- Headings: Geist 500-600, tight tracking (-0.02em) at large sizes. Body: 16px minimum on mobile, line-height 1.5.
- Numbers that change (counters, tallies, timers): tabular figures.

## Spacing, radius, lines
- Base unit 4px. Scale: 4, 8, 12, 16, 24, 32, 48, 64, 96.
- Content max width 1120px; gutters 20px mobile, 40px desktop.
- Radius: 8px small controls, 16px cards, 20px iMessage-style bubbles, 999px pills for buttons and status chips.
- Hairline borders (1px) for structure; no drop shadows except one soft shadow under a floating phone mock.
- Dot grid motif: a subtle round-dot pattern (`radial-gradient`, 1px dots, 16px pitch, very low opacity) behind the hero and the reveal. Nothing else decorative.

## Motion rules (Apple-grade restraint)
- Respond instantly: buttons scale to 0.97 on press (`:active`, about 100ms).
- Durations: 120-200ms for hovers and state changes; 300-450ms for entrances; springs for cards and flips (`motion` library, gentle, no overshoot wobble).
- Animate `transform` and `opacity` only.
- One entrance per section, once. No parallax, no tilt, no auto-carousels.
- Live feed items slide in 8px and fade, 200ms.
- Respect `prefers-reduced-motion`: everything rests, nothing stays hidden, confetti becomes a static "REVEALED" state.
- Big moments (Guardian block, Paid flip, reveal) may run up to 1.2s. Nothing else may.

## Landing page (`/`)
Sections, in order:
1. **Hero:** dot-matrix wordmark `SANTA PROTOCOL`, one-line pitch in Geist, one red pill button "Text JOIN to start" (the `sms:` link), QR code beside it on desktop and below on mobile. Faint dot grid behind.
2. **How it works:** three numbered steps in Doto numerals (Text JOIN, Answer the poll, Get your person in a DM).
3. **The seven agents:** a grid of small cards, each with an agent name in Geist Mono uppercase, one line of what it does, and a small status dot. Guardian card gets the red dot.
4. **Live proof:** real counters from the database (games, players), in Doto. Show 0 if 0.
5. **Footer:** links, "Not affiliated with Apple", licence credits.

Phone mock: an iMessage-style thread drawn in HTML/CSS in our own ink and paper bubbles (never copy Apple's bubble art or logos) showing the flow, animated once.

## Dashboard (`/live`, `/admin`)
Dark canvas. Layout on desktop: left column agent roster, centre agent activity feed, right column game state (players, poll, payments). Mobile: stacked, feed first.

### Agent activity feed
- Rows: timestamp (Geist Mono, grey), agent chip (uppercase mono), short action text (Geist), outcome.
- Newest at top, slide-in on arrival.
- Handles masked (`+44 •••• •• 123`). Assignments never shown before reveal.

### Guardian block moment (wow 1)
- The blocked row turns into a full-width strip: Doto `BLOCKED` in red, rule id in mono (`G1`), the redacted text, and a one-line reason.
- A red stamp animation: scale 1.15 -> 1.0 with a slight rotation, 350ms.
- A counter `LEAKS BLOCKED: 03` in Doto increments.

### Payment card (wow 2)
- A card styled like a receipt: dot-matrix amount, player name, status chip.
- On payment: the chip flips (`rotateY`) from `REQUESTED` to `PAID` in 600ms; status colour `--ok`. In demo mode the card carries a visible `MOCK` tag.

### Reveal (wow 3)
- Dashboard goes full-bleed dark, Doto `REVEALED`, a confetti burst in red, white and grey only (canvas-confetti), then the pairings appear one by one (they are no longer secret after the reveal).
- On phones the reveal is Linq's `confetti` screen effect; the dashboard mirrors it.

## The 3 "wow" demo moments
1. **Guardian block:** someone tries to leak who has who; the dashboard stamps `BLOCKED` in red dot-matrix type.
2. **Paid flip:** the payment card flips to `PAID` live.
3. **Confetti reveal:** confetti on all three phones and on the dashboard at the same time.

## iMessage message tone and format (W1, W3, W4)
- **Short:** at most 2 sentences per bubble, ideally under 160 characters. One idea per bubble; split longer replies into two sends only if needed (rate limit: 30 messages/min).
- **Emoji policy:** at most one emoji per bubble, and only these: 🎅 🎁 🤫 ✅ 🎄. No emoji walls, no emoji in Guardian blocks.
- **Plain text:** no markdown (`**bold**`), no headings. Avoid links in the first message of a new chat (Linq rule) and keep links rare elsewhere.
- **Agent signature:** start a DM thread with the agent name once ("Santa Protocol · Conductor"), not on every bubble.
- **Effects:** screen effects only for big moments: `confetti` (reveal), optionally `fireworks` or `sparkles`. Bubble effects (`slam`, `gentle`) at most once per game. Never an effect on the first message of a new chat. Effects are iMessage only.
- **Polls:** send the question as a text bubble, then the poll (polls have no title field).
- **Payment:** one short line, then the card. Never nag; one reminder at most.
- **Privacy:** never name pairs in the group; never repeat someone's wish to anyone but their giver.
- **British English**, warm, a little cheeky. Always offer a way out ("text STOP").

| Agent | Tone | Example |
|---|---|---|
| Conductor | Organised host | "Right, you're in. Budget poll is up. I'll close it at 9pm." |
| Matchmaker | Quiet, mysterious | "The names are drawn. Check your DMs. Don't tell a soul. 🤫" |
| Interviewer | Curious friend | "What would make you smile on Christmas morning? A photo works too." |
| Gift Scout | Practical, specific | "Three ideas under the budget. The first one fits that photo you sent." |
| Treasurer | Polite, precise | "Your share is on the card below. Tap to pay." |
| Guardian | Dry, firm | "Nice try. I can't say who has whom." |
| Santa | Theatrical | "Ho ho. Time to find out who has been watching you. 🎅" |

## Do / don't
**Do**
- Keep red for signals and the primary CTA.
- Use Doto for numbers and status labels only.
- Show real data; label mock data `MOCK`.
- Check desktop (1440) and mobile (390) screenshots before every UI PR (see `skills/visual-qa.md`).
- Keep tap targets at least 44px, visible focus rings, AA contrast.

**Don't**
- No Santa clip-art, snowflake emoji backgrounds, candy stripes, or green/gold Christmas palettes.
- No gradients, glassmorphism or heavy shadows.
- No more than three fonts.
- No invented numbers, users or testimonials.
- No Apple logos or copied iMessage artwork; draw our own bubbles.
- No layout shift when live data updates (reserve space for feed rows and counters).

## References
- Nothing brand guidelines (palette incl. N-Red `#C8102E`, dot-matrix type rules): https://nothing.wiki/download/nothing_brand_guidelines.pdf , https://nothing.wiki/nothing/brand_reference
- Nothing OS explained (dot matrix, red as recording light): https://vectree.io/c/nothingos
- Nothing-inspired UI spec (accent as signal, dot-matrix numbers): https://github.com/wangbh030722/vibe-nothing-ui-design/blob/main/DESIGN.md
- Nothing: https://nothing.tech
- Apple Human Interface Guidelines: https://developer.apple.com/design/human-interface-guidelines/ ; iMessage apps and stickers: https://developer.apple.com/design/human-interface-guidelines/imessage-apps-and-stickers
- xAI / Grok look (near-black, hairlines, mono labels, pills), third-party breakdowns: https://www.shadcn.io/design/xai , https://brands.nickharty.com/designs/xai/DESIGN.md ; https://x.ai
- Linq effects and cards: https://docs.linqapp.com/channel/imessage/api/resources/chats/methods/create/ , https://docs.linqapp.com/channel/payments/guides/payments/sending-payment-links/
- Skills used: see `skills/README.md`.
