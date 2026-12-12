# SKILLS

Design and quality skills for the build windows. `DESIGN.md` is the authority: if a skill disagrees with `DESIGN.md`, follow `DESIGN.md`.

## What's here
| Folder / file | What it is | Source | Licence |
|---|---|---|---|
| `santa-protocol-design/` | Our own short skill: applies `DESIGN.md` (North Pole Terminal) step by step | Written for this project | - |
| `visual-qa.md` | Visual QA step with playwright-cli: desktop + mobile screenshots checked against `DESIGN.md` | Written for this project | - |
| `vendor/taste-skill/` | Anti-slop frontend skill (text: `SKILL.md`, `references/`, `library/`). Its `assets/` and `scripts/` are NOT vendored (about 40 MB); get them from the source if wanted | https://github.com/Leonxlnx/taste-skill (commit 952435f) | MIT (`LICENSE` included) |
| `vendor/web-design-guidelines/` | UI review rules: accessibility, focus, forms, UX | https://github.com/vercel-labs/agent-skills | MIT (README of source) |
| `vendor/react-best-practices/` | React/Next.js performance rules (`SKILL.md` + full `REFERENCE.md`; the per-rule `rules/*.md` files are not copied because `REFERENCE.md` holds the same rules) | https://github.com/vercel-labs/agent-skills | MIT |
| `vendor/composition-patterns/` | React component composition (`SKILL.md` + full `REFERENCE.md`; per-rule files not copied) | https://github.com/vercel-labs/agent-skills | MIT |
| `vendor/apple-design/` | Apple-style fluid motion and feedback, translated to the web (by Emil Kowalski) | https://github.com/sickn33/agentic-awesome-skills , upstream https://github.com/emilkowalski/skills | MIT (`LICENSE` included) |
| `vendor/better-ui/` | Exact polish values: radii, shadows, icons, animation (by Jakub Krehel) | https://github.com/sickn33/agentic-awesome-skills , upstream https://github.com/jakubkrehel/skills | MIT |
| `vendor/better-typography/` | Type scale, spacing, font features, wrapping (by Jakub Krehel) | https://github.com/sickn33/agentic-awesome-skills , upstream https://github.com/jakubkrehel/skills | MIT |
| `vendor/emil-design-eng/` | Design engineering guide: animation, feedback, craft (by Emil Kowalski) | https://github.com/sickn33/agentic-awesome-skills , upstream https://github.com/emilkowalski/skills | MIT |
| `vendor/playwright-cli/` | Browser automation and screenshots from the command line | https://github.com/microsoft/playwright-cli (commit 9d4d8e9) | Apache-2.0 (`LICENSE` included) |

Vendored files are copied unchanged apart from adding a `LICENSE` file where the source repo keeps it only at the root or in its README. `vendor/AGENTIC-AWESOME-SKILLS-LICENSE` is that repo's MIT licence; its original written content is CC BY 4.0.

Considered but not added: `ui-visual-validator` (generic), `screenshots` (marketing shots, not QA), other design-taste variants. Link if needed: https://github.com/sickn33/agentic-awesome-skills

## Which window loads which skill
| Window | Person | Skills |
|---|---|---|
| **W5** web: landing + dashboard | B: Mann (manm15) | `santa-protocol-design`, `vendor/taste-skill` (SKILL.md + references/copy-voice.md, motion.md, layout-v4.md), `vendor/better-ui`, `vendor/better-typography`, `vendor/apple-design`, `vendor/web-design-guidelines`, `vendor/react-best-practices`, `vendor/playwright-cli` + `visual-qa.md` |
| **W1** Linq + Conductor + Santa | A: Riyansh | `DESIGN.md` section "iMessage message tone and format"; `vendor/playwright-cli` only to screenshot message logs / dashboard states it affects |
| **W3** Interviewer + Gift Scout | B: Mann (manm15) | `DESIGN.md` section "iMessage message tone and format" |
| **W4** Treasurer | B: Mann (manm15) | `DESIGN.md` tone section (payment messages), payment card wording |
| **W0**, **W2** | A: Riyansh | none needed (no UI) |

## How to load them in Devin
These are planning files in this kit repo. On the day, W0 (or the owner) copies the `skills/` folder and `DESIGN.md` into the app repo so every window can read them.
1. In the Devin session prompt, add: "Before building any UI, read `DESIGN.md`, `skills/santa-protocol-design/SKILL.md` and `skills/visual-qa.md` in this repo and follow them."
2. To install skills where an agent looks for them, playwright-cli can do it: `playwright-cli install --skills` (into `.claude/skills`) or `playwright-cli install --skills=agents` (into `.agents/skills`). Whether Devin reads those folders: verify at venue. Otherwise just tell Devin to read the `SKILL.md` file by path; that always works.
3. Install the CLI once per session: `npm install -g @playwright/cli@latest` then `playwright-cli install-browser` (see https://github.com/microsoft/playwright-cli). If the venue network blocks installs, use Playwright's own screenshot API instead.
4. Never let a skill override folder ownership in `TEAM.md` or the no-secrets rule.
