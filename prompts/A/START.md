# START HERE: Part A (Riyansh), runbook

Written for Riyansh's own AI assistant (e.g. Grok Bot): Riyansh gives it the kit repo URL, it reads `README.md` first (section 4), then follows this runbook and launches the Devin windows below. Riyansh can also follow it by hand.

Your half: **the core loop and integration.** You own `main`, the shared types, the Linq connection, the draw, the Guardian and the reveal. Mann (manm15) owns W3, W4, W5.
Kit repo (these docs): https://github.com/Riyu-D1/santa-protocol. App repo: `https://github.com/Riyu-D1/santa-protocol-app` = the new empty repo you create below.

## 1. Prerequisites (before 10:00)
1. **Accounts, logged in on your laptop:** GitHub (Riyu-D1), Devin, Vercel, Supabase, Linq sandbox. OpenAI and Nebius are mostly Mann's, but you need them for integration.
2. **Create the empty app repo** (e.g. `Riyu-D1/santa-protocol-app`). Add Mann (manm15) as a collaborator. Connect Devin to it. Give Devin read access to this kit repo, or, if you can't, copy `AGENTS.md`, `CONTRACTS.md`, `TEAM.md`, `WINDOWS.md`, `APIS.md`, `DESIGN.md`, `skills/`, `prompts/` and `.env.example` into the app repo yourself before launching W0. W0 also copies `AGENTS.md`, `DESIGN.md` and `skills/` if they are missing.
3. **Write the app repo URL into both START files' paste blocks** in place of `https://github.com/Riyu-D1/santa-protocol-app`, and send it to Mann.
4. **Linq:** get the sandbox line, and text it from all 3 demo iPhones (inbound-first rule).
5. **Secrets:** add values in Devin's secrets settings and in Vercel env settings. **Never paste a secret into a Devin chat, a PR or a doc.** Only names go in prompts.

| Env var (from `.env.example`) | Who sets it | Where |
|---|---|---|
| `LINQ_API_KEY`, `LINQ_API_BASE`, `LINQ_FROM_NUMBER`, `LINQ_WEBHOOK_SECRET` | Riyansh | Devin secrets + Vercel |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` | Riyansh (W0) | Devin secrets + Vercel |
| `ADMIN_TOKEN`, `CRON_SECRET`, `DEMO_MODE` | Riyansh (W0) | Devin secrets + Vercel |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_JOIN_NUMBER` | Riyansh, after the first Vercel deploy (share the values with Mann; they are public) | Vercel |
| `NEBIUS_API_KEY`, `NEBIUS_BASE_URL`, `NEBIUS_VISION_MODEL`, `NEBIUS_TEXT_MODEL` | Mann (W3) | Devin secrets + Vercel |
| `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_TRANSCRIBE_MODEL` | Mann (W3) | Devin secrets + Vercel |

## 2. Launch, in order
The assistant opens a new Devin session on `https://github.com/Riyu-D1/santa-protocol-app` for each window and sends the block. The block points Devin at the window prompt file; `prompts/A/W*.md` can also be pasted as-is (the part below its `---` line).

**10:00, W0 (scaffold + DB + shared types)**
```
You are W0 for Santa Protocol. Repo: https://github.com/Riyu-D1/santa-protocol-app (the app). Planning docs: https://github.com/Riyu-D1/santa-protocol (if they are already copied into this repo, read them here).
Read AGENTS.md, CONTRACTS.md, TEAM.md, WINDOWS.md, APIS.md, then follow prompts/A/W0.md exactly, including its "Done when".
Work on branch a/w0-scaffold. Edit only W0's folders. Open a PR titled "A/W0: scaffold, schema, types". Never merge; only Riyansh merges, after his explicit yes.
Never ask for or print secrets. If a secret is missing, name it and stop that step.
```

**10:00, W2 (Matchmaker + Guardian), in parallel with W0**
```
You are W2 for Santa Protocol. Repo: https://github.com/Riyu-D1/santa-protocol-app. Planning docs: https://github.com/Riyu-D1/santa-protocol (or this repo if copied).
Read AGENTS.md, CONTRACTS.md (sections 4 and 6), TEAM.md, then follow prompts/A/W2.md exactly, including its "Done when".
Work on a branch a/w2-<topic>. Edit only lib/agents/matchmaker/, lib/guardian/, app/api/demo/leak/. If W0 is not merged yet, use a local Vitest setup and rebase later.
Open a PR titled "A/W2: matchmaker + guardian". Never merge. No secrets.
```

**About 10:30, after W0 is merged: W1 (Linq gateway + Conductor + Santa reveal)**
```
You are W1 for Santa Protocol. Repo: https://github.com/Riyu-D1/santa-protocol-app. Planning docs: https://github.com/Riyu-D1/santa-protocol (or this repo if copied).
Read AGENTS.md, CONTRACTS.md (sections 3-7 and 9), APIS.md, DESIGN.md ("iMessage message tone and format"), then follow prompts/A/W1.md exactly, including its "Done when".
Must-have: webhook dedupe (CONTRACTS.md 9a) with the test "same event twice = one action, one reply". Share hook (9b) only after the core loop works.
Work on branches a/w1-<topic>. Edit only W1's folders. PRs titled "A/W1: ...". Never merge. Never ask for or print secrets.
```

## 3. Between windows
- Review PRs from both halves. Merge only after your explicit yes on that PR. For UI PRs, look at the desktop and mobile screenshots.
- Wire Mann's agents into Conductor: on `game.drawn` call Interviewer; on wish updates call Gift Scout; in COLLECTING call Treasurer; at reveal call Santa.

## 4. Sync points (London)
| Time | Check |
|---|---|
| **11:00** contract freeze | W0 merged; `/api/health` 200 on Vercel; webhook subscription points at Vercel; open contract questions closed with Mann |
| **13:00** sync 1 | JOIN round-trip works; duplicate webhook test passes; group + poll work; Matchmaker + Guardian merged with tests |
| **15:00** sync 2 | Full loop on 3 phones: draw, private DMs, Guardian live; Mann's agents called from Conductor; first public version live for peer notes |
| 15:00-16:00 | 2/2/1 gate (SUBMIT.md): you give note 1 |
| **16:30** integration freeze | End-to-end run on 3 phones with confetti reveal. After this, bug fixes only |
| 17:30 | Submit: you press the button (SUBMIT.md "Definition of ship-ready") |

After each step the assistant reports to Riyansh: windows running, PRs waiting for his yes, blockers, and what is due at the next sync.
