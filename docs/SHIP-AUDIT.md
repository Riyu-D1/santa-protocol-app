# Ship-readiness audit

Baseline: commit `d244097` on `main`, run locally with `DATABASE_CLIENT=fake`, `DEMO_MODE=true`, a production build, and no real messages or payments. Desktop captures are 1440×900; mobile captures are 390×844. The full local rehearsal passed 10/10 beats.

Scores are qualitative product-judgement scores from 1–10:

- **Progress** — visible shipped product ambition and completeness.
- **Works** — clarity, reliability and freedom from broken states.
- **Users** — likelihood that a real host or friend understands and completes the flow.
- **Memory** — whether the surface creates a memorable, filmable moment.
- **Apple** — “Would Apple feature this?” polish bar.

## Target design direction

Santa Protocol should feel like a premium paper Christmas card that has come alive: warm ivory paper, deep cranberry red, pine green, soft ink typography, generous spacing, tactile cards, subtle grain and shadow, and small moments of motion that feel like paper, snow and workshop machinery rather than neon tech. The workshop is the product’s toy theatre: composed, warm, legible and emotionally charming. Every page should answer one job quickly, use one clear action, and never expose internal engineering language.

Palette and type specimen:

| Role | Direction |
|---|---|
| Paper | `#f4f2ef`, snow `#fffdf9`, ink `#111111`, line `#e4e1dd` |
| Brand | red `#c8102e`, deep red `#8e0b20`, pine `#1f5b3f`, ok `#1f7a4d` |
| Display | warm editorial serif, tightened slightly, used for headlines and reveal titles |
| Body | highly legible neutral sans, 16px minimum body copy |
| Numeric/code | tabular geometric mono, only for codes, counters and technical labels |
| Motion | 120–240ms entrances, gentle easing, no large motion for reduced-motion users |

## Surface scores

| Surface | Progress | Works | Users | Memory | Apple | Main judgement |
|---|---:|---:|---:|---:|---:|---|
| `/` landing | 7 | 8 | 5 | 5 | 4 | Functional and honest, but the pixel display font, dense grey copy, unexplained QR and mismatched elf portraits make it feel like a hackathon prototype rather than a premium product. |
| `/j/<code>` invite | 7 | 8 | 6 | 5 | 5 | Clear QR and code, but plain hierarchy and little sense of occasion. Unknown/expired states need a graceful designed treatment. |
| `/live` index | 5 | 7 | 3 | 2 | 3 | Bare internal-looking form; does not explain what the viewer is about to see. |
| `/live/<CODE>` active board | 6 | 7 | 5 | 4 | 3 | The idea is strong, snow/reactive moments are promising, and one-card status is right, but small pale mannequins, scattered props and empty floor undermine it. |
| Guardian block moment | 6 | 7 | 5 | 5 | 4 | The event is visible and understandable, but composition and character appeal are weak. |
| Reveal moment | 5 | 7 | 4 | 5 | 3 | It is labelled and animated, yet ends as a crowded line of cropped, stern-looking robots with overlapping tags and sparse confetti. Not yet a signature moment. |
| `/live/_dev/*` previews | 6 | 7 | 2 | 2 | 2 | Useful implementation tools, but publicly reachable and visually internal. |
| `/status` | 6 | 8 | 4 | 2 | 4 | Truthful DB-backed health is good; presentation is plain and reads as an operations table rather than a product surface. |
| `/privacy` | 6 | 8 | 5 | 2 | 4 | Honest and readable, but visually plain and long-form. |
| `/terms` | 6 | 8 | 5 | 2 | 4 | Same: truthful and usable, not yet product-polished. |
| `/admin` | 3 | 7 | 2 | 1 | 1 | Dark engineering console, violates the light-paper rule, and feels like a different product. |
| `/dashboard` | 3 | 7 | 2 | 1 | 1 | Truthful counts, but dark/unfinished and table-heavy. |
| 404 | 1 | 4 | 1 | 0 | 1 | Next.js default; no way back and no brand. |
| SMS script | 8 | 9 | 7 | 6 | 7 | Best-polished surface: concise, stage-aware and warm. Still has leftover edge-copy mismatch and some repeated “nothing to reply yet” phrasing. |
| Overall product | 6 | 8 | 5 | 4 | 3 | Engineering is sound; visual and emotional polish are now the limiting factor. |

## Evidence captures

Desktop:

- [Landing](ship-audit-shots/desktop-home.webp)
- [Invite](ship-audit-shots/desktop-invite.webp)
- [Live index](ship-audit-shots/desktop-live-index.webp)
- [Live active board](ship-audit-shots/desktop-live-open.webp)
- [Guardian block](ship-audit-shots/desktop-live-block.webp)
- [Reveal](ship-audit-shots/desktop-live-reveal.webp)
- [Bot matrix](ship-audit-shots/desktop-dev-bots.webp)
- [Props preview](ship-audit-shots/desktop-dev-props.webp)
- [Status](ship-audit-shots/desktop-status.webp)
- [Privacy](ship-audit-shots/desktop-privacy.webp)
- [Terms](ship-audit-shots/desktop-terms.webp)
- [Admin locked](ship-audit-shots/desktop-admin-locked.webp)
- [Admin unlocked](ship-audit-shots/desktop-admin-unlocked.webp)
- [Dashboard](ship-audit-shots/desktop-dashboard.webp)
- [404](ship-audit-shots/desktop-not-found.webp)

Mobile:

- [Landing](ship-audit-shots/mobile-home.webp)
- [Invite](ship-audit-shots/mobile-invite.webp)
- [Live index](ship-audit-shots/mobile-live-index.webp)
- [Live active board](ship-audit-shots/mobile-live-open.webp)
- [Guardian block](ship-audit-shots/mobile-live-block.webp)
- [Reveal](ship-audit-shots/mobile-live-reveal.webp)
- [Bot matrix](ship-audit-shots/mobile-dev-bots.webp)
- [Props preview](ship-audit-shots/mobile-dev-props.webp)
- [Status](ship-audit-shots/mobile-status.webp)
- [Privacy](ship-audit-shots/mobile-privacy.webp)
- [Terms](ship-audit-shots/mobile-terms.webp)
- [Dashboard](ship-audit-shots/mobile-dashboard.webp)
- [404](ship-audit-shots/mobile-not-found.webp)

## Ranked fix list

1. **Rebuild character appeal and scale (P0).** Replace glassy pale finishes with warm toy-like materials, soften eyes/brows, add readable outfits/name tags, and make active elves approximately 35–40% of frame height without breaking mobile fit.
2. **Compose the workshop as a set (P0).** Add walls/windows/garlands/fairy lights, remove the empty pale floor, cluster stations intentionally, warm the key light, and keep shadows/contact shadows consistent.
3. **Make the reveal a real signature moment (P0).** Dim lights warmly, gather elves around the tree with gifts, light the tree, burst snow/confetti in palette, show a tasteful completion card, keep pairs private, fit the whole cast on mobile, and make the moment replayable.
4. **Fix mobile `/live` framing (P0).** Use portrait-aware wide framing for group beats, avoid following one elf at the expense of the cast, and make the status card add phase/count/progress rather than echo the speech bubble.
5. **Create one light-paper design system (P0).** Shared tokens, type scale, buttons, cards, inputs, nav, footer, feedback states, focus states and reduced-motion behaviour across every route.
6. **Replace the typography (P0).** Retire the pixel/dot-matrix display font in product surfaces in favour of a warm editorial serif plus readable sans, with tabular figures for codes and counts.
7. **Rebuild the landing hero and onboarding (P0).** Five-second comprehension, one strong CTA, explained QR, short host/friend paths, a looping or live workshop preview, three visual steps, actual 3D elf representations, concise FAQ and polished footer.
8. **Restyle admin, dashboard, status and live index (P0).** No dark pages; preserve token protection and truthful DB-only counts while making the surfaces coherent and intentional.
9. **Add branded error states (P0).** Designed 404 and error boundary with a way back; graceful unknown/expired invite and live-board states.
10. **Make the product installable (P0).** Web manifest, maskable icons, Apple touch icon, safe-area handling, offline static fallback, no service-worker caching of game data, and Capacitor notes.
11. **Fix SEO/social foundations (P0/P1).** Safe metadataBase default, per-page metadata, robots.txt, sitemap.xml, canonical URLs and designed OG images for landing/invite/live.
12. **Close SMS/game leftovers (P0/P1).** Expired-poll copy mismatch, idempotent/recoverable partial group creation, and documented exact poll-close platform limit. Preserve HELP/STATUS/STOP and the already-strong concise voice.
13. **Gate development previews (P0).** `/live/_dev/*` should require development/demo gating in production.
14. **Meet accessibility as a product feature (P0).** WCAG 2.2 AA contrast/focus/keyboard/labels/landmarks plus a text summary of live-board state for screen readers.
15. **Hit measurable mobile performance (P0).** Lighthouse 95+ median of three runs where feasible; lazy-load the heavy scene, compress assets, use adaptive quality and keep static fallbacks.
16. **Add recap/rematch/spectator value only after P0 (P1).** Shareable recap image, host REMATCH, projector mode and optional muted sound/haptics are worthwhile but secondary to fixing first impressions.
17. **Polish legal/trust pages (P1).** Keep the honest copy but give it the same editorial system, navigation and readable structure.
18. **Extend rehearsal and e2e coverage (P1).** Preserve the strong fake-DEMO rehearsal while adding coverage for any new host controls, rematch and edge cases that are actually implemented.

## Explicit audit notes

- The existing SMS logic, fake-DEMO database, rehearsal harness, legal-page honesty, per-game QR work, compact single-card direction, props library and reactive snow are worth keeping.
- No real carrier delivery, iMessage rendering, production payment, physical-device frame rate or production AI latency was proven in this audit.
- The rehearsal result is strong evidence for deterministic game logic, not evidence of real-world deliverability.
- The current audit screenshots are local DEMO/MOCK captures, not invented user activity.
