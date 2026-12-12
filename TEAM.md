# TEAM: two builders, two halves

**Part A: Riyansh.** **Part B: Mann (manm15).** Each person hands off their own Devin windows and stays in charge of their half. The team size limit is 1-2 builders (rules), so two is allowed.

| | Part A (Riyansh) | Part B (Mann (manm15)) |
|---|---|---|
| Windows | **W0** scaffold + DB + shared types (first, ~30 min), **W1** Linq gateway + Conductor + **Santa reveal**, **W2** Matchmaker + Guardian | **W3** Interviewer + Gift Scout (Nebius vision, OpenAI), **W4** Treasurer (payments + labelled demo-mode fallback), **W5** web: landing with sms: JOIN link + live dashboard |
| Also owns | **Integration and `main`**, the end-to-end demo loop (JOIN -> group -> poll -> draw -> DMs -> reveal) | AI and payments features, the public face (and its visual quality, see `DESIGN.md`), the README-for-judges draft |
| Folders | `/` config, `lib/types/`, `lib/db/`, `lib/config/`, `supabase/migrations/`, `.github/`, `HANDOFF.md`, `lib/linq/`, `lib/agents/conductor/`, `lib/agents/santa/`, `app/api/linq/`, `app/api/cron/`, `app/api/demo/advance/`, `lib/agents/matchmaker/`, `lib/guardian/`, `app/api/demo/leak/` | `lib/agents/interviewer/`, `lib/agents/giftscout/`, `lib/ai/`, `lib/agents/treasurer/`, `app/api/payments/`, `app/(site)/`, `app/dashboard/`, `app/live/`, `app/admin/`, `app/api/dashboard/`, `app/api/join-info/`, `app/api/demo/start/`, `components/`, `public/`, plus `app/page.tsx` (landing page, replaces W0's placeholder) |

**One change from the first plan:** Santa (the reveal) moved from W4 to W1, so Part A owns the whole demo loop and Part B is only payments, AI and web. Nothing else changed in the split.

No folder belongs to both people. If a window needs something in the other half's folder, it writes the request in `HANDOFF.md` (append-only, one section per window) and carries on with a stub.

## Branches and PRs
- Branches: Part A uses `a/w0-<topic>`, `a/w1-<topic>`, `a/w2-<topic>`. Part B uses `b/w3-<topic>`, `b/w4-<topic>`, `b/w5-<topic>`.
- Each person opens their own PRs into `main`. Title: `A/W1: short description` or `B/W3: short description`.
- **Only Riyansh merges to `main`, and only after his explicit yes on that PR.** Mann (manm15) asks; nobody merges their own PR without that yes.
- Before merging: CI green (lint, types, tests), rebased on `main`, and the diff touches only the owner's folders. UI PRs also carry the visual QA screenshots (`skills/visual-qa.md`).
- Small PRs (under about 400 lines). Each PR says what runs, how it was tested, and what is mocked.

## Sync checkpoints (London time)
| Time | Checkpoint | A brings | B brings |
|---|---|---|---|
| 10:00 | Kick-off, 5 min | W0 started | W3, W4, W5 started on mocks |
| **11:00** | **Contract freeze** | W0 merged; list of open contract questions closed | Mocks checked against the frozen contract |
| **13:00** | Sync 1 | JOIN round-trip, group + poll, Matchmaker + Guardian merged | Interviewer handling a text DM on mocks; landing page draft with first desktop + mobile screenshots |
| **15:00** | Sync 2 | Full loop wired: draw, private DMs, Guardian live; B's pieces called from Conductor | W3 merged with Nebius vision on a photo; W5 dashboard reading real DB; W4 payment card or demo mode |
| 15:00-16:00 | **2/2/1 gate** | See SUBMIT.md | See SUBMIT.md |
| **16:30** | **Integration freeze** | End-to-end run on 3 phones, reveal with confetti | Payment card flips to Paid (or labelled demo), dashboard live, README draft, visual QA passed |
| 17:30 | Submit | Riyansh presses submit | Checks the submission text |

After 16:30 only bug fixes, no new features.

## Changing a contract
1. Anyone proposes a change by writing it in `HANDOFF.md` under "Contracts" with: what changes, why, and which windows are affected.
2. Riyansh (owner of `lib/types/` and migrations) agrees or declines with Mann (manm15), then W0's session opens a PR titled `contracts: ...`.
3. After the **11:00 contract freeze**, only changes both people agree are blocking are allowed.
4. Nobody edits `lib/types/`, `lib/db/` or migrations except W0's session.

## Who demos what (60-90 s demo)
| Moment | Owner |
|---|---|
| Landing page and JOIN link | B (W5) |
| JOIN, group chat, budget poll | A (W1) |
| Draw and private DMs | A (W1/W2) |
| Photo -> Nebius vision -> gift ideas | B (W3) |
| Guardian blocks a leak | A (W2) |
| Payment card flips to Paid | B (W4) |
| Live dashboard | B (W5) |
| Confetti reveal | A (W1, Santa) |
| Presenting | Decide on the day |

## Secrets and access
- Mann (manm15) has been invited as a collaborator on this kit repo. Add him to the app repo when it is created on the day. Don't share passwords.
- Keys go into Vercel/Devin secret settings. Never in chat, code or PRs.
