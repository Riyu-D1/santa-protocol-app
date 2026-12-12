# Visual QA with playwright-cli

Required before any PR that changes UI (W5 always; W1 and W4 when they change what the dashboard or message log shows). The goal is to catch ugly, broken or off-brand screens before a human sees them.

Skill reference: `skills/vendor/playwright-cli/SKILL.md`.

## Setup (once per session)
```bash
npm install -g @playwright/cli@latest
playwright-cli install-browser
pnpm dev   # or pnpm build && pnpm start
```

## Capture
Take screenshots of each page you touched: `/`, `/live`, `/admin` (and any state).

Desktop:
```bash
playwright-cli open http://localhost:3000/
playwright-cli resize 1440 900
playwright-cli screenshot --full-page --filename=qa/landing-desktop.png
```

Mobile (iPhone-sized):
```bash
playwright-cli close
playwright-cli open http://localhost:3000/ --device="iPhone 15"
playwright-cli screenshot --full-page --filename=qa/landing-mobile.png
```

Demo states (use `DEMO_MODE=true` and labelled `MOCK` fixtures):
- Guardian block visible: trigger `/api/demo/leak` from `/admin`, then screenshot `/live` -> `qa/live-guardian-block.png`.
- Payment card after flip to PAID -> `qa/live-paid.png`.
- Reveal state -> `qa/live-reveal.png`.
- Reduced motion: `playwright-cli set-reduced-motion reduce`, screenshot, then `playwright-cli clear-reduced-motion`.

Also check the console: `playwright-cli console error` should show no errors.

## Checklist against DESIGN.md
- [ ] Palette only from the token table; red used as a signal or primary CTA only.
- [ ] Doto only on wordmark, numbers and status labels; Geist elsewhere; Geist Mono for logs.
- [ ] Spacing on the 4px grid; radii 8/16/20/pill; hairlines, no heavy shadows.
- [ ] No horizontal scroll at 390px wide; tap targets at least 44px.
- [ ] Text readable: AA contrast, no clipped or overlapping text, no layout shift.
- [ ] Phone numbers masked; no assignments before reveal.
- [ ] Mock data labelled `MOCK`.
- [ ] The three wow moments (Guardian block, Paid flip, reveal) look deliberate and finish within about 1.2s.
- [ ] Reduced motion: nothing hidden, no animation stuck.
- [ ] No console errors.

## Report in the PR
Attach or link the screenshots (desktop + mobile per page), list any checklist item that failed and how you fixed it, and say what is `MOCK`. Keep `qa/` out of git unless the owner wants the images kept (add `qa/` to `.gitignore` otherwise).
