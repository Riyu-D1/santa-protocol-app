# Upgrade audit: hackathon main to polished demo

Audit date: 14 December 2026  
Baseline: `origin/main` at `51da882c6e69f8150cd159920f579e301653d2a5` (`Clarify onboarding, interviews, and live-board completion (#42)`)  
Method: production build run locally in `DEMO_MODE`, desktop 1440×900 and mobile 390×844 Chromium, existing unit/integration/e2e tests, and inspection of the rehearsal path. No production credentials, real messages, real payments, or real AI calls were used.

## Executive verdict

| Judging criterion | Baseline score | Why |
| --- | ---: | --- |
| Progress shipped | 8/10 | The landing, invite, admin surface, live board, workshop, bots, payments concept and broad test suite already exist. |
| It actually works | 5/10 | The offline state-machine test passes, but a real local zero-to-finish game cannot run without Supabase credentials. |
| Real users | 3/10 | Missing privacy/terms, incomplete QR join, iMessage-only positioning and no credential-free rehearsal path block real-use confidence. |
| Memorability | 9/10 | The 3D workshop is already the signature surface, but primitive bots, clutter and weak performance keep it from feeling finished. |

Existing automated evidence on this baseline:

- `pnpm test`: 60/60 files, 489/489 tests passed.
- Focused `lib/linq/core-loop.e2e.test.ts`: passed in memory.
- `pnpm test:e2e`: 21 passed, 1 skipped across desktop/mobile.
- `pnpm rehearse`: blocked before the first beat because `LINQ_WEBHOOK_SECRET`, `ADMIN_TOKEN`, `CRON_SECRET`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are absent; more importantly, the app has no local fake database path.
- Lighthouse 12.8.2 against the local production build: mobile emulation performance 98, accessibility 100, best practices 96, SEO 100; desktop preset performance 100, accessibility 96, best practices 96, SEO 100. The desktop accessibility deduction is small grey text in the phone illustration failing contrast (3.84:1 where 4.5:1 is required). The baseline therefore already clears the 90+ target, but the final landing must preserve that while fixing contrast and unused JavaScript where practical.

## Baseline screenshots

![Desktop landing before](upgrade-audit/before-desktop-landing.png)

![Mobile landing before](upgrade-audit/before-mobile-landing.png)

![Desktop live board before](upgrade-audit/before-desktop-live.png)

![Mobile live board before](upgrade-audit/before-mobile-live.png)

![Desktop bot gallery before](upgrade-audit/before-desktop-bots.png)

![Mobile bot gallery before](upgrade-audit/before-mobile-bots.png)

![Mobile invite before](upgrade-audit/before-mobile-invite.png)

## Fifteen highest-impact fixes, ranked

Status legend: `pending` = not yet verified in a PR; `in progress` = assigned workstream branch exists or implementation is underway; `done` = fixed and verified in an open PR.

| Rank | Fix | Primary win | Workstream | Status |
| ---: | --- | --- | --- | --- |
| 1 | Make a full local game runnable without Supabase by adding an explicit local/fake database path, wiring admin demo creation to it, and rehearsing zero-to-finish through real app logic. | Proves “it actually works” to judges and unlocks every other test. | Reliability | in progress |
| 2 | Replace primitive glossy bot shapes with the rigged CC0 robot model, cloned per agent with state-mapped crossfaded animations. | Largest visual/memorability upgrade. | Live board | in progress |
| 3 | Add the cinematic gift-wrap/reveal moment with snow/confetti in palette, synced to reveal but never exposing pairs. | Signature moment people remember. | Live board | in progress |
| 4 | Make poll close timing truthful and actually close on time instead of saying “10 minutes” while waiting for a quarter-hour tick or inbound text. | Removes a visible product lie and stuck-state risk. | SMS | in progress |
| 5 | Add concise stage-aware HELP and STATUS replies, graceful unknown-text handling, and casual replies where deterministic and safe. | Makes the SMS game usable by non-experts. | SMS | in progress |
| 6 | Complete QR onboarding: keep generic host JOIN QR, but put a per-game `JOIN <CODE>` QR directly on `/j/<code>` and clarify host vs guest paths. | Reduces friction for real users and demos. | Landing/onboarding | in progress |
| 7 | Ship concise `/privacy` and `/terms` pages and link them in the footer; they currently 404. | Trust blocker for phone-number messaging. | Landing/onboarding | in progress |
| 8 | Fix mobile bot-gallery information hierarchy and live-timeline `Matchmaker` clipping. | Makes the most distinctive surface readable on phones. | Live board | in progress |
| 9 | Detect software WebGL/low FPS and simplify/fall back; preserve mobile performance and desktop readability. | Prevents the demo from feeling broken on ordinary hardware/headless environments. | Live board | in progress |
| 10 | Replace the dense player list/log side panel with one small status card and reduce overlapping bubbles/pills on the board. | Makes the workshop readable instead of visually noisy. | Live board | in progress |
| 11 | Re-key UUID-shaped public dashboard identifiers as synthetic public keys while preserving pair/text privacy. | Reduces unnecessary operational identifier exposure. | Live board | in progress |
| 12 | Rework the landing so a stranger understands the product in five seconds: hero, three steps, big QR/join number, live demo embed/link and FAQ. | Improves first impression, real-user clarity and judge comprehension. | Landing/onboarding | in progress |
| 13 | Compress/strip agent image metadata and shrink the embedded contact-card image; current assets carry C2PA/JUMBF metadata and the vCard is about 259 KB. | Improves privacy hygiene, load performance and mobile contact-card UX. | Landing/onboarding | in progress |
| 14 | Prove duplicate texts, late joiners, leavers and odd player counts in the rehearsal path, and add `/status` with real DB-backed counts only. | Reliability evidence rather than hopeful manual testing. | Reliability | in progress |
| 15 | Polish residual trust/details: browser titles, empty telemetry states, referral zero display, OG/favicon, accessibility/performance measurements, and text-message-first rather than iMessage-only positioning. | Makes the product feel intentionally finished rather than hackathon-scaffolded. | Landing/onboarding | in progress |

## Baseline defects behind the ranking

1. **No credential-free full rehearsal.** `lib/db/client.ts` always constructs a Supabase service client. Admin demo creation fails closed with “The database is not configured, so nothing was changed.” The offline core-loop test is strong, but it is not the running product path.
2. **Legal/trust surface missing.** `/privacy` and `/terms` are 404 and the footer links only GitHub and Live board.
3. **QR flow stops halfway.** Landing QR pre-fills only bare `JOIN`; guests still need to edit in the game code manually. `/j/<code>` correctly pre-fills `JOIN <code>` in the SMS link but does not display a QR.
4. **Mobile bot gallery is effectively illegible.** Five fixed columns at 390 px leave roughly 57 px per card; names clip and the cards mostly become coloured dots.
5. **Desktop bot names/visual hierarchy are weak.** Duty labels dominate while names are difficult to read.
6. **Mobile timeline clips `Matchmaker`** as `Matchmak…` despite no document overflow.
7. **Desktop WebGL performance risk.** In software-rendered Chromium the desktop scene measured about 5.8 fps; mobile non-WebGL timeline was about 60 fps. Hardware will differ, but there is no clear software-GL downgrade.
8. **Board composition is cluttered.** Chat bubbles, payment pills and feed cards overlap near the top while a large lower area is empty.
9. **Public JSON exposes unnecessary UUID-shaped identifiers.** The MOCK payload correctly hides pairs/raw phone numbers, but still includes UUID-shaped operational/player identifiers.
10. **Agent assets are heavy and carry generated-image metadata.** Source JPGs are about 187–227 KB each and contain C2PA/JUMBF strings; the contact vCard embeds a large image.
11. **Poll timing is not truthful.** Copy says the poll closes after 10 minutes, while closure depends on a later tick or inbound text.
12. **SMS help/state recovery is incomplete.** HELP/STATUS are not consistently stage-aware, unknown text handling is not polished, and some commands require overly exact phrasing.
13. **Real-user channel story is narrow.** “Over iMessage” and iPhone-only effects/payments are fine for a Linq demo, but the product story should be text-first with richer iMessage behaviour as enhancement.
14. **Some public surfaces look unfinished.** Examples include duplicated browser titles, empty telemetry badges and decorative zeros that read like punctuation.
15. **No public operational health page.** `/status` does not exist; health must use real counts only and label DEMO/local data honestly.

## Workstream ownership for this upgrade

- Live board + memorability: `app/live/**`, workshop e2e specs.
- SMS experience: `lib/agents/**`, `lib/linq/**`, `lib/guardian/**`, `lib/ai/**`, `app/api/linq/**`, `app/api/cron/**`.
- Landing/onboarding/legal/assets: landing/invite/legal/OG/contact-card surfaces.
- Reliability: `lib/db/**`, demo/admin/status/rehearsal path.
- Orchestrator: this audit document, cross-workstream integration and final verification.

## Completion log

This section is updated as PRs are opened and verified.

| Workstream | PR | Verification status | Remaining notes |
| --- | --- | --- | --- |
| Audit | [#43](https://github.com/Riyu-D1/santa-protocol-app/pull/43) | Baseline audit documented; verify/Vercel/Devin Review green at initial publication. | Update this file as implementation PRs land. |
| Live board + memorability | pending | Implementation in progress. | Needs independent GUI/code inspection. |
| SMS experience | pending | Implementation in progress. | Needs copy/state test inspection. |
| Landing/onboarding | pending | Implementation in progress. | Needs GUI/accessibility inspection. |
| Reliability | pending | Implementation in progress. | Needs actual local rehearsal proof. |

## What could not be proven on baseline

- Real Supabase schema integration, real Linq network behaviour, real AI latency/output, real payment cards, physical iPhone rendering, cron concurrency, and real zero-to-finish carrier delivery.
- A full local game through the running web app, because there was no local database backend.
- True hardware-GPU frame rates; software-rendered Chromium measurements are a warning signal, not a universal measurement.
