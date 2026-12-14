# Ship report

Scope: the ship-ready pass on top of `main` commit `d244097`, reviewed as the combined local result of [PR #48](https://github.com/Riyu-D1/santa-protocol-app/pull/48), [PR #49](https://github.com/Riyu-D1/santa-protocol-app/pull/49), [PR #50](https://github.com/Riyu-D1/santa-protocol-app/pull/50) and [PR #51](https://github.com/Riyu-D1/santa-protocol-app/pull/51). Nothing in this pass was merged by Devin.

Scores below are qualitative product-judgement scores from 1–10 in the order **progress / works / users / memorability / Apple-polish**. “After” means the proposed combined PR set run locally in `DATABASE_CLIENT=fake`, `DEMO_MODE=true`; it does not mean the owner has merged it.

## Pull requests

| PR | Contents |
|---|---|
| [PR #48 — Ship audit](https://github.com/Riyu-D1/santa-protocol-app/pull/48) | Baseline route-by-route audit, screenshots, target design direction and ranked P0/P1 fix list. |
| [PR #49 — Ship-ready SMS and recovery fixes](https://github.com/Riyu-D1/santa-protocol-app/pull/49) | Expired-poll copy correction and recoverable/idempotent partial group creation. |
| [PR #50 — Ship-ready public web shell and PWA](https://github.com/Riyu-D1/santa-protocol-app/pull/50) | Light-paper design system, warm editorial typography, landing/page polish, branded 404/error states, metadata/canonical/OG/robots/sitemap, installable PWA shell, offline static fallback and Capacitor notes. |
| [PR #51 — Ship-ready live workshop and cinematic reveal](https://github.com/Riyu-D1/santa-protocol-app/pull/51) | Warm composed 3D workshop, toy-like elf materials/outfits/tags, portrait-aware camera, progress-aware status card, tree-centred gift gathering, warm reveal lighting/confetti/replay, and production gating for `/live/_dev/*`. |
| [PR #52 — Ship-ready final report](https://github.com/Riyu-D1/santa-protocol-app/pull/52) | This report, plus the same deterministic software-WebGL handoff-test wait as #50 so the report branch can be green independently of merge order. |

## Before/after surface scores

| Surface | Before | After | What changed |
|---|---:|---:|---|
| `/` landing | 7/8/5/5/4 | 8/9/8/7/8 | Editorial type, clearer hero/join paths, explained QR, real workshop imagery, stronger metadata/social shell. |
| `/j/<code>` invite | 7/8/6/5/5 | 8/9/8/6/8 | More graceful visual hierarchy, canonical/OG treatment and designed missing/expired states. |
| `/live` index | 5/7/3/2/3 | 7/8/6/4/7 | Branded entry points and clearer explanation of the public read-only board. |
| `/live/<CODE>` active board | 6/7/5/4/3 | 8/8/7/8/7 | Composed workshop interior, warmer elves, readable beats, better portrait framing and progress-aware side card. |
| Guardian block moment | 6/7/5/5/4 | 8/8/7/7/7 | More legible staged event inside the composed workshop; still count-only and pair-free. |
| Reveal moment | 5/7/4/5/3 | 9/8/7/9/8 | Tree-centred gathering, visible gifts, warm practicals, confetti, completion card and replay. |
| `/live/_dev/*` previews | 6/7/2/2/2 | 7/8/5/2/5 | Still internal tools, but no longer publicly exposed in production by default. |
| `/status` | 6/8/4/2/4 | 8/9/7/3/8 | Light-paper product treatment while preserving DB-backed truthful counts. |
| `/privacy` | 6/8/5/2/4 | 7/8/6/2/6 | Uses the coherent public shell; copy remains long-form legal/trust content. |
| `/terms` | 6/8/5/2/4 | 7/8/6/2/6 | Same coherent shell and readable structure. |
| `/admin` | 3/7/2/1/1 | 7/8/5/2/7 | Moved onto light paper with branded typography; remains a protected operational surface. |
| `/dashboard` | 3/7/2/1/1 | 7/8/5/2/7 | Moved onto light paper; remains data-dense by nature. |
| 404/error | 1/4/1/0/1 | 8/9/8/5/8 | Branded recovery pages with useful routes back. |
| SMS script | 8/9/7/6/7 | 9/9/8/7/8 | Copy mismatch fixed; warm concise HELP/STATUS/STOP flow preserved. |
| Overall product | 6/8/5/4/3 | 8/9/7/8/8 | The largest remaining gap is real-world proof, not local product completeness. |

## Measured performance

Lighthouse 12.8.2, local Linux VM production build, median of 3 runs. Mobile uses Lighthouse mobile emulation; desktop uses `--preset=desktop`.

| Route | Mobile P/A/BP/SEO | Desktop P/A/BP/SEO |
|---|---:|---:|
| `/` | 97/100/100/100 | 100/100/100/100 |
| `/j/MOCK` | 96/100/100/100 | 100/100/100/100 |
| `/status` | 95/100/100/100 | 100/100/100/100 |

Workshop FPS: local headless Chromium uses software WebGL and measured only about 1–4 fps; that is a measurement of the CI-like software rasteriser, not a phone GPU. Physical mid-range-phone FPS remains unproven and must be checked on real hardware. The scene does include adaptive DPR/low-detail fallback, compressed/lazy assets, reduced-motion/timeline fallbacks and a lower snow count in low-detail mode.

## Tests and rehearsal

- [PR #48](https://github.com/Riyu-D1/santa-protocol-app/pull/48): CI green (5/5 checks) when last checked.
- [PR #49](https://github.com/Riyu-D1/santa-protocol-app/pull/49): lint/typecheck passed; 592/592 unit tests passed; 10/10 local rehearsal beats passed; CI green (5/5 checks) when last checked.
- [PR #50](https://github.com/Riyu-D1/santa-protocol-app/pull/50): lint/typecheck passed; 590/590 unit tests passed; production build passed; local e2e passed 35 passed/1 intentionally skipped before the final service-worker cache/test-timing fixes; production smoke verified manifest/robots/sitemap/service worker/offline/OG/canonical behavior; after the final cache-scope fix, the offline shell was re-verified (`cached:true`, offline fallback rendered); the focused desktop handoff-artifact e2e passed after the final timing fix. Final CI is green (5/5 checks).
- [PR #51](https://github.com/Riyu-D1/santa-protocol-app/pull/51): lint/typecheck passed; 590/590 unit tests passed; 10/10 local rehearsal beats passed. Full local e2e passed 35 passed/1 intentionally skipped on the pre-review head; after the review fixes, lint/typecheck and 590/590 unit tests passed again. Final CI is green (5/5 checks).
- Combined local merge of [PR #50](https://github.com/Riyu-D1/santa-protocol-app/pull/50) and [PR #51](https://github.com/Riyu-D1/santa-protocol-app/pull/51): merge completed cleanly in either order tested locally; lint/typecheck passed; 590/590 unit tests passed; full desktop/mobile e2e passed 35 passed/1 intentionally skipped.

## Needs owner

- Merge or close each PR manually: [PR #48](https://github.com/Riyu-D1/santa-protocol-app/pull/48), [PR #49](https://github.com/Riyu-D1/santa-protocol-app/pull/49), [PR #50](https://github.com/Riyu-D1/santa-protocol-app/pull/50), [PR #51](https://github.com/Riyu-D1/santa-protocol-app/pull/51), [PR #52](https://github.com/Riyu-D1/santa-protocol-app/pull/52). Devin did not merge anything.
- No new database migration is required by these PRs.
- No required new production env var. Optional/test-only configuration: `NEXT_PUBLIC_APP_URL` can override the safe public metadata origin; `LIVE_DEV_PREVIEWS=true` can expose `_dev` previews outside production and should not be set publicly.
- Verify on real hardware/credentials before judging or launch: iPhone PWA install/splash/safe areas, iMessage rendering, carrier delivery, Linq group participant add/remove, real payment cards, production AI latency, and mid-range-phone WebGL FPS.
- Production Supabase/provider credentials and any existing launch migrations remain owner-owned operational steps; this pass did not use production secrets or run migrations.

## Not done or not proven

- No real users, carrier delivery, production payment, production AI call, production database or physical phone was exercised.
- The exact silent poll-close announcement cannot be guaranteed in a serverless minute-cron environment. Logical closure is exact because late votes do not count; the announcement remains best-effort/backstopped.
- Linq participant add/remove is asynchronous and can fail cross-service; the code now recovers persisted partial group creation, but a provider crash before the group id write cannot be perfectly differentiated from a retry.
- A physical mid-range phone FPS measurement is missing, so the >30 fps requirement is not proven.
- Manual WCAG auditing was not exhaustive. Lighthouse accessibility is 100 on measured routes, and focus/contrast/reduced-motion/text-summary work is present, but a full assistive-technology audit was not performed.
- The reveal has warm practical lighting and confetti, but not a fully modeled theatrical lighting-dim sequence.
- In-product recap share cards, automatic share clip/GIF generation, REMATCH, spectator/projector mode, optional sound/haptics, host text controls, themes and HISTORY were not implemented; P0 polish and correctness took priority.
- A native Capacitor wrapper was not built; `docs/CAPACITOR.md` documents the path and constraints.
- `/live/_dev/*` production gating is implemented and locally tested, but not verified on the deployed production environment because these PRs are not merged/deployed.
