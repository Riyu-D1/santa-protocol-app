# SUBMIT

**Riyansh presses submit. Nobody else does.** Target 17:30, deadline for the cash-on-the-day prize is the event's 18:00 end (verify the exact wording at the venue).

## Definition of ship-ready
All of these before 17:30:
- [ ] **Deployed URL works on a phone:** the Vercel production URL opens on a phone with no password or login, and the landing page and JOIN button work there.
- [ ] **Core loop end-to-end with real phones:** JOIN -> group chat -> budget poll -> draw -> private DMs -> reveal with confetti, run on the team's iPhones against the deployed app, not just locally.
- [ ] **Health route:** `GET /api/health` returns 200 on the production URL.
- [ ] **README for judges** done (outline below), with the live URL and real, dated numbers.
- [ ] **Demo video** recorded (60-90 s) as the backup if the live demo fails.
- [ ] **2/2/1 gate done:** shows green in the app (split below).
- [ ] Visual QA passed on desktop and mobile (`skills/visual-qa.md`).

## Checklist
- [ ] Team of 2 set in the app. Main Challenge = Linq. Power-Ups = Nebius, Luxor Agent Cloud (can change until submit closes).
- [ ] Live public URL opens with no password. Landing page loads on mobile.
- [ ] JOIN link works from a fresh phone that has never texted the line.
- [ ] Linq line is live and the webhook subscription is registered to the production URL.
- [ ] 2/2/1 gate shows green: 2 notes given (>= 2 min each), 2 received, 1 change shipped and explained.
- [ ] Visual QA done on `/`, `/live`, `/admin`: desktop + mobile screenshots checked against `DESIGN.md` (`skills/visual-qa.md`). (B)
- [ ] Nebius proof: live `NebiusModelBadge` on `/live` (model id, latency ms, tok/s from real calls), sub-2s reply logs, `NEBIUS_MODEL_ID` + `api.tokenfactory.nebius.com/v1` visible in the public repo, real token usage in the Token Factory dashboard. (B)
- [ ] Luxor proof: Gift Scout sandbox session id, shop URLs opened and an in-sandbox screenshot, code path named in the README. (B)
- [ ] README for judges done (outline below). Repo public or access given, no secrets (run a secret scan first).
- [ ] Backup demo video recorded (60-90 s).
- [ ] Outside user count is the real number from the dashboard, with the date. If it is 4, write 4.

## 2/2/1 gate split
Rules: give 2 notes (test two OTHER builders' live projects for at least 2 minutes each via the tester link in the app), receive 2 notes, ship 1 change tied to feedback. Own-team projects never count. Notes under 2 minutes don't count.

| Step | Who | When |
|---|---|---|
| Give note 1: test another builder's project >= 2 min, write a concrete note | **Riyansh (A)** | 15:00-15:20 (can start earlier, e.g. 12:00-12:20 if a project is live) |
| Give note 2: test a different other builder's project >= 2 min | **Mann (manm15) (B)** | 15:00-15:20 |
| Publish first working public version | A deploys, B checks the link opens with no password | by 15:00 |
| Receive 2 notes: ask two other builders in the room to test | **B** finds testers and watches them; **A** keeps the demo stable | 15:15-15:45 |
| Pick the 1 change to ship from the notes received | Both, 2-minute decision | 15:45 |
| Ship the change (in the owner's folders) and write what changed | Whoever owns the affected folder; Riyansh merges | 15:45-16:15 |
| Confirm the gate shows green in the app | **B** | by 16:30 |

If the gate isn't green by 16:15, it becomes the top priority; the 17:30 submit still holds.

## Demo script outline (60-90 s, three phones on a table)
1. (0:00) One line: "Secret Santa, entirely in iMessage, no app." Show the landing page and the JOIN link. *(B)*
2. (0:10) Three phones tap JOIN. Conductor welcomes them in a group chat. *(A)*
3. (0:25) Budget poll in the group. Votes land. Dashboard updates live. *(A, dashboard B)*
4. (0:35) Draw. Each phone gets a private DM. Show that the group chat says nothing about who has who. *(A)*
5. (0:45) Interviewer: send a photo; Nebius vision reads it; Gift Scout replies with real shop links inside budget, found by its Luxor sandbox browser. *(B)*
6. (0:55) **Guardian moment (wow 1):** trigger a leak attempt (demo route). Dashboard stamps `BLOCKED` with the rule id. Santa replies in character. *(A)*
7. (1:05) **Paid flip (wow 2):** payment card in the chat flips to **Paid** (or labelled demo mode); dashboard card flips too. *(B)*
8. (1:15) **Reveal (wow 3):** confetti on all three phones and the dashboard. Close on the real numbers: groups run, people who joined (real, from the dashboard). *(A)*

## README for judges outline
1. One-line pitch + live URL + JOIN number/QR.
2. 30-second "try it" steps.
3. The 7 agents in one table (what each does, which model/API).
4. Architecture diagram (simple boxes): iMessage -> Linq -> webhook -> agents -> Guardian -> Linq.
5. Linq features used (group chat, polls, effects, payment card, [voice if shipped]).
6. Nebius usage: every iMessage reply runs on an open model via Token Factory (model id, typical latency and tok/s from the badge), plus vision on photos.
7. Luxor usage (Gift Scout runs a real browser in a Luxor sandbox to find real listings under budget).
8. What shipped vs what is planned, honestly.
9. Real usage: numbers straight from the dashboard, dated.
10. How the feedback gate changed the product (the 1 change).

## Submission write-up skeleton (fill from facts only)
- What it is (1 sentence).
- Who used it (real count, date).
- What changed after feedback (1-2 sentences, name the tester note).
- What's next.
