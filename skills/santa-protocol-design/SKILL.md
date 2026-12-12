---
name: santa-protocol-design
description: Apply the Santa Protocol visual direction ("North Pole Terminal") to the landing page, live view and dashboard. Read DESIGN.md first.
---

# Santa Protocol design skill

`DESIGN.md` in the repo root is the source of truth. This file is the short working procedure.

## Before you build
1. Read `DESIGN.md` fully.
2. Skim `skills/vendor/better-ui/SKILL.md` (radii, borders, motion values) and `skills/vendor/better-typography/SKILL.md` (scale, wrapping).
3. Write down which surface you are building: landing (light) or dashboard/live (dark).

## Tokens to set up once (in your own folder, e.g. `app/(site)/tokens.css` or the Tailwind theme)
- Colours: red `#C8102E`, red-deep `#8E0B20`, snow `#FFFFFF`, paper `#F4F2EF`, ink `#111111`, night `#0A0A0A`, night-card `#161616`, night-line `#2A2A2A`, grey `#6B6B6B`, grey-light `#A3A3A3`, line `#E4E1DD`, ok `#1F7A4D`.
- Fonts via `next/font/google`: Doto (dot-matrix: wordmark, numbers, status labels), Geist (everything else), Geist Mono (logs, rule ids, timestamps).
- Radius 8 / 16 / 20 / pill. Spacing on a 4px grid. Hairline borders, no shadows.

## Build order
1. Tokens and fonts.
2. Layout shells for landing and dashboard, mobile first.
3. Components: JOIN pill button, QR block, agent cards, activity feed row, Guardian block strip, payment card with flip, reveal overlay.
4. Motion: press feedback, feed slide-in, the three wow moments. Reduced-motion fallback.
5. States: loading, empty (show 0, not fake numbers), error, `MOCK` label on any mock data.
6. Run `skills/visual-qa.md` before opening the PR.

## Checks
- Red appears only as a signal or on the primary CTA.
- Doto is never used for paragraphs.
- No clip-art Christmas, gradients, glassmorphism.
- Phone numbers masked. Assignments hidden before reveal.
- Contrast AA, tap targets 44px, visible focus.
