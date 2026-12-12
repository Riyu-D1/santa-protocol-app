# PLAN (all times London = UTC in December)

Two builders: **Part A = Riyansh** (W0, W1, W2, integration), **Part B = Mann (manm15)** (W3, W4, W5). See TEAM.md.

## Rules check (read 11 Dec 2026, https://merryshipmas.com/rules)
- "Building runs Dec 12 to Dec 19 (the sprint starts in the app Sat 12 Dec 03:00 UTC...)".
- The page says **nothing** about pre-written code, boilerplate or planning docs. It does not contain a "build something new" line either (that came from elsewhere; re-check the Luma/app text at the venue).
- So: planning docs now are fine. **No code, scaffold or boilerplate before 03:00 UTC Sat 12 Dec.** Safest is to start W0 when the app shows the sprint as open.
- Teams: "Build solo or in a team of 1-2". Two builders is allowed.
- Eligibility line: "You must be 18 or older and an adult where you live; one account per person." Eligibility and prize claims (ID, tax form) are each entrant's own responsibility.
- Submit closes Sun 20 Dec 07:59 UTC. Judging 21-23 Dec. Needs a **live public URL, no password wall**.

## Before kick-off checklist (planned Fri 11 Dec; tick anything still open)
- [ ] Confirm your spot: https://tally.so/r/bZIZ4E (red and white dress code, laptop, charger, photo ID). Mann confirms his too.
- [ ] Form the team of 2 in the Merry Shipmas app (teams can be adjusted until submit). Pick: Main Challenge **Linq**, Power-Ups **Nebius** + **Luxor Agent Cloud**.
- [ ] Accounts logged in, both builders: GitHub, Vercel, Supabase, OpenAI (credits), Nebius Token Factory (https://tokenfactory.nebius.com), Luxor (https://luxor.ai, card needed for free credits, Riyansh decides), Devin. Mann (manm15) is invited to this kit repo.
- [ ] Both read `DESIGN.md` (direction "North Pole Terminal") and `skills/README.md`.
- [ ] Linq sandbox signup: https://help.linqapp.com/linq-sandbox . **Decision:** the 7-day clock starts when a line is assigned, and judging is 21-23 Dec. Signing up on Saturday morning gives the most days. Ask Linq staff at the venue about an extension or production access (verify at venue).
- [ ] Linq dashboard: check whether **Agent Pay / Stripe Connect** (https://zero.linqapp.com/organization/payments) lets you complete onboarding (needs business details + bank account). If not, Treasurer runs in a labelled fallback (see APIS.md).
- [ ] 3 iPhones with iMessage on. Friends lined up to text JOIN: aim for 5+ people who are NOT other builders (outside users score 20 points; peer testers are excluded).
- [ ] Secrets: add keys to Vercel/Supabase/Devin secret settings yourself. Never paste them in chat or a PR.
- [ ] Make a new EMPTY repo for the app (name e.g. `santa-protocol-app`) and add Mann (manm15) as collaborator. Keep this kit repo separate.
- [ ] Charge laptops, bring a hotspot as backup for venue wifi.
- [ ] Each person gives the kit repo URL (https://github.com/Riyu-D1/santa-protocol) to their own AI assistant, which reads `README.md` first and then their START runbook: `prompts/A/START.md`, `prompts/B/START.md`.

## Saturday timeline (both lanes)
| Time | Part A (Riyansh): W0, W1, W2, integration | Part B (Mann (manm15)): W3, W4, W5 |
|---|---|---|
| 03:00+ | Sprint open in app. (Optional early start of W0.) | - |
| 09:30-10:00 | Arrive. Linq line, text it from all 3 phones (unlocks replies). Keys into env. Create empty app repo. | Arrive. Nebius/OpenAI keys into Devin secrets. Read START brief and DESIGN.md. |
| 10:00-10:30 | **W0** scaffold, DB, types, Vercel. **W2** Matchmaker + Guardian in parallel. | **W3** Interviewer on mocks. **W4** Treasurer on mocks. **W5** landing page on labelled MOCK fixtures, tokens and fonts from DESIGN.md. |
| ~10:30 | Merge W0 (A's yes). Start **W1** Linq + Conductor. | Rebase W3/W4/W5 onto real types. |
| **11:00** | **Contract freeze** (both). Webhook subscription pointed at Vercel. | Close any contract questions with A. |
| 11:00-13:00 | JOIN round-trip, group chat, poll. Message copy per DESIGN.md. | Interviewer DM flow, Gift Scout, dashboard draft. |
| **13:00** | **Sync 1.** Draw + Guardian merged with tests. | **Sync 1.** Interviewer handles a text DM; landing draft with desktop + mobile screenshots. |
| 13:00-15:00 | Wire private DMs, call B's agents from Conductor, Guardian live. | Nebius vision on a photo, W4 card or demo mode, dashboard on real DB, wow moments. |
| **15:00** | **Sync 2.** Full loop on 3 phones. **Publish first public version** for peer notes. | **Sync 2.** W3 merged, W5 dashboard live. |
| 15:00-16:00 | **2/2/1 gate:** see split in SUBMIT.md. | **2/2/1 gate:** see split in SUBMIT.md. |
| 16:00-16:30 | Santa reveal with confetti, end-to-end run. | Payment card flips to Paid (or labelled demo), visual polish, visual QA. |
| **16:30** | **Integration freeze.** Bugs only after this. | **Integration freeze.** |
| 16:30-17:00 | Real outside users (people in the room, not builders) run a game. Record backup demo video. | Help run outside users; README-for-judges draft. |
| 17:00-17:30 | Submission text, demo rehearsal. | README-for-judges finished, Nebius/Luxor proof gathered. |
| **17:30** | **Submit** (Riyansh presses the button). 30 min buffer to 18:00. | Check the submission text. |
| After | Online week: real groups, fixes, voice (stretch). Check whether a submission can be updated after submitting (verify at venue). | Same. |

## Cut list (drop in this order if behind)
1. Voice (Santa calls) 2. Agentcard 3. Gift Scout Luxor live search (keep a plain LLM list) 4. Voice-note transcription (keep photos) 5. Polls beyond the budget poll 6. Extra dashboard animation (keep the three wow moments).
**Never cut:** JOIN, group chat, draw, private DMs, Guardian, webhook dedupe, reveal with confetti, public landing page, README.

## After the core loop (lower priority)
- **"Start your own Secret Santa" share hook** (CONTRACTS.md section 9b): Santa's post-reveal DM with the `?ref=<ref_code>` landing link (W1), landing page "Started from ..." line and dashboard referrals tile (W5). Start only once the core loop works end-to-end on 3 phones; drop it if behind at 16:00.
- Webhook dedupe (CONTRACTS.md section 9a) is **not** in this list: it is a must-have for W1.

## Risks
- Sandbox: recipients must text first; in groups EVERY participant must have texted first. JOIN solves this by design.
- 30 messages/minute across the whole sandbox account. Queue sends. Dashboard shows queue depth.
- Stripe via Linq may not be available. Fallback in APIS.md.
- Linq line expires 7 days after assignment (judging is after that). Ask at venue.
- Public wifi blocking webhooks: deploy to Vercel early, don't rely on ngrok alone.
- Two people editing the same file: prevented by folder ownership in TEAM.md.
- Design drift between windows: DESIGN.md is the single reference; visual QA before UI PRs.
