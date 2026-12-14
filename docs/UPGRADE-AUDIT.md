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
| Memorability | 8/10 | The 3D workshop is already the signature surface, but primitive bots, clutter and weak performance keep it from feeling finished. |

Post-upgrade evidence-based estimate, after the four open implementation PRs: **progress shipped 9/10, it actually works 8/10, real users 7/10, memorability 9/10**. This is an engineering estimate, not a judge prediction; “works” and “real users” remain capped until production credentials, real carrier delivery and physical phones are exercised.

Baseline surface scores (1–10 per judging criterion):

| Surface | Progress | Works | Real users | Memorability | Main baseline reason |
| --- | ---: | ---: | ---: | ---: | --- |
| Landing first impression | 8 | 8 | 4 | 6 | Attractive page, but iMessage-first positioning, small QR and sparse FAQ limited stranger comprehension. |
| Invite/QR join | 7 | 5 | 4 | 5 | Invite link existed, but guests had no per-game QR and still had to edit/understand the join text. |
| SMS zero-to-finish flow | 7 | 4 | 4 | 5 | Core engine existed, but HELP/STATUS/unknown texts, truthful poll timing, SMS voting and late-join handling were incomplete. |
| Live board, desktop | 9 | 7 | 5 | 8 | Already distinctive, but primitive bots, clutter, UUID-shaped ids and performance risk reduced polish. |
| Live board, mobile | 7 | 5 | 5 | 5 | Timeline/gallery information clipped and the rich scene was not confidently usable on phones. |
| Admin/demo rehearsal | 6 | 3 | 2 | 3 | Demo controls existed but failed closed without production-like Supabase credentials. |
| Trust/legal/status | 2 | 2 | 1 | 1 | `/privacy`, `/terms` and `/status` were absent or not useful, despite phone-number messaging. |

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
| 1 | Make a full local game runnable without Supabase by adding an explicit local/fake database path, wiring admin demo creation to it, and rehearsing zero-to-finish through real app logic. | Proves “it actually works” to judges and unlocks every other test. | Reliability | done |
| 2 | Replace primitive glossy bot shapes with the rigged CC0 robot model, cloned per agent with state-mapped crossfaded animations. | Largest visual/memorability upgrade. | Live board | done |
| 3 | Add the cinematic gift-wrap/reveal moment with snow/confetti in palette, synced to reveal but never exposing pairs. | Signature moment people remember. | Live board | done |
| 4 | Make poll close timing truthful and actually close on time instead of saying “10 minutes” while waiting for a quarter-hour tick or inbound text. | Removes a visible product lie and stuck-state risk. | SMS | done |
| 5 | Add concise stage-aware HELP and STATUS replies, graceful unknown-text handling, and casual replies where deterministic and safe. | Makes the SMS game usable by non-experts. | SMS | done |
| 6 | Complete QR onboarding: keep generic host JOIN QR, but put a per-game `JOIN <CODE>` QR directly on `/j/<code>` and clarify host vs guest paths. | Reduces friction for real users and demos. | Landing/onboarding | done |
| 7 | Ship concise `/privacy` and `/terms` pages and link them in the footer; they currently 404. | Trust blocker for phone-number messaging. | Landing/onboarding | done |
| 8 | Fix mobile bot-gallery information hierarchy and live-timeline `Matchmaker` clipping. | Makes the most distinctive surface readable on phones. | Live board | done |
| 9 | Detect software WebGL/low FPS and simplify/fall back; preserve mobile performance and desktop readability. | Prevents the demo from feeling broken on ordinary hardware/headless environments. | Live board | done |
| 10 | Replace the dense player list/log side panel with one small status card and reduce overlapping bubbles/pills on the board. | Makes the workshop readable instead of visually noisy. | Live board | done |
| 11 | Re-key UUID-shaped public dashboard identifiers as synthetic public keys while preserving pair/text privacy. | Reduces unnecessary operational identifier exposure. | Live board | done |
| 12 | Rework the landing so a stranger understands the product in five seconds: hero, three steps, big QR/join number, live demo embed/link and FAQ. | Improves first impression, real-user clarity and judge comprehension. | Landing/onboarding | done |
| 13 | Compress/strip agent image metadata and shrink the embedded contact-card image; current assets carry C2PA/JUMBF metadata and the vCard is about 259 KB. | Improves privacy hygiene, load performance and mobile contact-card UX. | Landing/onboarding | done |
| 14 | Prove duplicate texts, late joiners, leavers and odd player counts in the rehearsal path, and add `/status` with real DB-backed counts only. | Reliability evidence rather than hopeful manual testing. | Reliability | done |
| 15 | Polish residual trust/details: browser titles, empty telemetry states, referral zero display, OG/favicon, accessibility/performance measurements, and text-message-first rather than iMessage-only positioning. | Makes the product feel intentionally finished rather than hackathon-scaffolded. | Landing/onboarding | done |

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
| Live board + memorability | [#47](https://github.com/Riyu-D1/santa-protocol-app/pull/47) | Open at `2d558da`; verify, Vercel and Devin Review green. Independently inspected desktop/mobile goldens, reveal WebP frames and a 390×844 GUI reveal capture; final cross-workstream integration is recorded below. | Real physical-phone FPS is still unproven because this machine only has software WebGL. Portrait framing keeps the active text readable, but the full five-elf gather can still crop at the edges on very narrow screens. |
| SMS experience | [#44](https://github.com/Riyu-D1/santa-protocol-app/pull/44) | Open at `951028e`; verify/Vercel/Devin Review green. Independently merged with landing+reliability and ran lint, typecheck, 590/590 unit tests and 10/10 local rehearsal passes. | Poll closure is logically exact (`closes_at` enforced), but in total silence the lock announcement is still best-effort within the 5-minute GitHub scheduler/backstop. Linq participant adds are queued 202 and cross-service rejection can be asynchronous; this limitation is documented in the PR. |
| Landing/onboarding | [#45](https://github.com/Riyu-D1/santa-protocol-app/pull/45) | Open at `70ca53d`; verify, Vercel and Devin Review green. Final mobile Lighthouse is measured: performance 94, accessibility/best-practices/SEO 100. | Physical-device carrier behaviour remains unproven; FAQ now avoids claiming full parity on non-iMessage devices. |
| Reliability | [#46](https://github.com/Riyu-D1/santa-protocol-app/pull/46) | Open at `76f5436`; verify, e2e, Vercel and Devin Review all green. Independently rehearsed 10/10 and integrated with SMS. | Real Supabase, real carrier delivery and physical devices remain outside local proof. |


## Final cross-workstream integration check

The four implementation branches were merged together in a local disposable integration worktree (never pushed) through `951028e` + `70ca53d` + `76f5436` + `2d558da`. That merge is evidence only; every owner-facing PR remains independent and unmerged.

| check | result |
|---|---|
| `pnpm lint` / `pnpm typecheck` | both pass |
| `pnpm test` | 65 files, 590/590 tests passed |
| `pnpm rehearse:local` | 10/10 beats passed, including duplicate joins, odd-player draw, late join, post-draw leaver and clean reveal |
| `E2E_PORT=3106 pnpm test:e2e` | 35 passed, 1 pre-existing skipped across desktop + mobile |
| GUI inspection | desktop/mobile goldens, genuine reveal WebP frames, payment framing and a live 390×844 reveal capture inspected independently |
| Lighthouse final landing | mobile performance 94, accessibility/best-practices/SEO 100; desktop performance/accessibility/best-practices/SEO 100 |

## Remaining unproven or unfinished after the upgrade

- **Real-world delivery is still unproven**: no production Supabase migrations, real carrier delivery, real iPhone/iMessage group behaviour, real payment cards, real AI latency or production cron were exercised. Those need the owner-only credentials/devices.
- **Physical-phone FPS is unproven.** This machine only has software WebGL (roughly 5fps, not representative). The mitigation is real — `PerformanceMonitor` low-detail mode plus timeline/still fallbacks — but a physical iPhone/Android pass is still required.
- **Poll closure is logically exact, announcement is best-effort in total silence.** Late votes never count after `closes_at`; if nobody texts, the lock announcement waits for activity or the 5-minute GitHub Actions backstop. A truly exact silent announcement needs minute-level scheduling infrastructure.
- **Linq participant add/remove is asynchronous.** The API returns 202 and is iMessage-group-only; a later cross-service rejection cannot currently be reconciled. SMS fallback keeps the game usable.
- **Physical-device landing performance is still not measured.** The explicit Lighthouse target is now proven locally (mobile performance 94, accessibility/best-practices/SEO 100; desktop performance/accessibility/best-practices/SEO 100), but real phone CPU/network behaviour can still differ.
- **Very narrow portrait composition is a compromise.** At 390×844 the reveal text and active elves are readable, but the outer edge of the five-elf gather can crop. This is preferable to shrinking the cast below legibility, but deserves a physical-device visual pass.
- **Rare partial group-creation crash window remains.** If group creation succeeds in Linq but the process crashes before polling starts, a join in that narrow window could theoretically consent without being added to the group. The normal late-join race is handled.
- **Minor copy mismatch remains.** The expired-poll refusal can use the generic “voting already started” close copy even when the precise issue is expiry.
- **`/live/_dev/props` is a public noindex development preview.** It exposes no game data, but the owner may still want to production-gate it.

## What could not be proven on baseline

- Real Supabase schema integration, real Linq network behaviour, real AI latency/output, real payment cards, physical iPhone rendering, cron concurrency, and real zero-to-finish carrier delivery.
- A full local game through the running web app, because there was no local database backend.
- True hardware-GPU frame rates; software-rendered Chromium measurements are a warning signal, not a universal measurement.
