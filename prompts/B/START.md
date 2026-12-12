# START HERE: Part B (Mann (manm15)), runbook

Written for Mann's own AI assistant (e.g. Grok Bot): Mann gives it the kit repo URL, it reads `README.md` first (section 4), then follows this runbook and launches the Devin windows below. Mann can also follow it by hand.

Your half: **the AI agents, payments and the web face.** Riyansh (Part A) owns W0, W1, W2, integration and `main`.
Kit repo (these docs): https://github.com/Riyu-D1/santa-protocol. App repo: `https://github.com/Riyu-D1/santa-protocol-app` = the new empty repo Riyansh creates; he sends you the URL.

## 1. Prerequisites (before 10:00)
1. **Accounts, logged in on your laptop:** GitHub (manm15, collaborator on the kit repo and the app repo), Devin connected to both repos, Vercel (preview deploys), Nebius Token Factory, OpenAI.
2. **Get `https://github.com/Riyu-D1/santa-protocol-app` from Riyansh** and put it into the paste blocks below.
3. **Secrets:** add your Nebius and OpenAI values in Devin's secrets settings. Riyansh adds the Supabase and app values in Vercel and shares them with Devin through secrets. **Never paste a secret into a Devin chat, a PR or a doc.**

| Env var (from `.env.example`) | Who sets it |
|---|---|
| `NEBIUS_API_KEY`, `NEBIUS_BASE_URL`, `NEBIUS_VISION_MODEL`, `NEBIUS_TEXT_MODEL` | You (W3) |
| `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_TRANSCRIBE_MODEL` | You (W3) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` | Riyansh (W0) |
| `LINQ_*` | Riyansh (W1). Your agents never call Linq directly |
| `ADMIN_TOKEN`, `CRON_SECRET`, `DEMO_MODE` | Riyansh (W0) |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_JOIN_NUMBER` | Riyansh, after the first Vercel deploy (public values) |

## 2. Launch, in order
The assistant opens a new Devin session on `https://github.com/Riyu-D1/santa-protocol-app` for each window and sends the block. The block points Devin at the window prompt file; `prompts/B/W*.md` can also be pasted as-is (the part below its `---` line).

**10:00, W3 (Interviewer + Gift Scout)**
```
You are W3 for Santa Protocol. Repo: https://github.com/Riyu-D1/santa-protocol-app. Planning docs: https://github.com/Riyu-D1/santa-protocol (or this repo if copied).
Read AGENTS.md, CONTRACTS.md (sections 2, 4, 6), APIS.md, DESIGN.md ("iMessage message tone and format"), then follow prompts/B/W3.md exactly, including its "Done when".
Work on branches b/w3-<topic>. Edit only lib/agents/interviewer/, lib/agents/giftscout/, lib/ai/. Until W0 merges, use labelled mocks in your own folders.
PRs titled "B/W3: ...". Never merge; only Riyansh merges, after his explicit yes. Never ask for or print secrets.
```

**10:00, W5 (landing page + live dashboard), in parallel with W3**
```
You are W5 for Santa Protocol. Repo: https://github.com/Riyu-D1/santa-protocol-app. Planning docs: https://github.com/Riyu-D1/santa-protocol (or this repo if copied).
Read AGENTS.md, DESIGN.md, skills/README.md, skills/santa-protocol-design/SKILL.md, CONTRACTS.md (sections 2, 7, 9b), then follow prompts/B/W5.md exactly, including its "Done when" and the design skills it lists.
Work on branches b/w5-<topic>. Edit only W5's folders (see WINDOWS.md). Until W0 merges, use labelled MOCK fixtures.
Run skills/visual-qa.md (desktop + mobile screenshots) before every UI PR. Share hook (CONTRACTS.md 9b) only after the core loop works.
PRs titled "B/W5: ...". Never merge. Never ask for or print secrets.
```

**10:00, W4 (Treasurer), in parallel with W3 and W5**
```
You are W4 for Santa Protocol. Repo: https://github.com/Riyu-D1/santa-protocol-app. Planning docs: https://github.com/Riyu-D1/santa-protocol (or this repo if copied).
Read AGENTS.md, CONTRACTS.md, APIS.md (payments and fallback), DESIGN.md ("iMessage message tone and format"), then follow prompts/B/W4.md exactly, including its "Done when".
Work on branches b/w4-<topic>. Edit only lib/agents/treasurer/, app/api/payments/. Send through outbound.send() (W1) or a labelled stub until W1 merges.
PRs titled "B/W4: ...". Never merge. Never fake a payment: simulated payments are labelled MOCK. Never ask for or print secrets.
```

## 3. Until W0 lands
Build against `CONTRACTS.md` with labelled mocks and stubs **in your own folders** (e.g. `lib/ai/__mocks__/`, `app/(site)/_mock/`). When W0 merges, rebase and swap to the real `lib/types/` and `lib/db/` helpers.

## 4. Sync points (London)
| Time | Bring |
|---|---|
| **11:00** contract freeze | Your mocks checked against the frozen contract; contract questions raised in `HANDOFF.md` |
| **13:00** sync 1 | Interviewer handles a text DM (on mocks if needed); landing page draft with first desktop + mobile screenshots |
| **15:00** sync 2 | W3 merged with Nebius vision on a photo; W5 dashboard reading the real DB; W4 payment card or labelled demo mode |
| 15:00-16:00 | 2/2/1 gate (SUBMIT.md): you give note 2 and find testers for the notes received |
| **16:30** integration freeze | Payment card flips to Paid (or labelled demo), dashboard live, README-for-judges draft, visual QA passed |
| 17:30 | Submit: check Riyansh's submission text |

After each step the assistant reports to Mann: windows running, PRs waiting for Riyansh's yes, blockers, and what is due at the next sync.

## Rules for your windows
- Agents return `OutboundIntent`s for `outbound.send()` (W1). Contract changes go in `HANDOFF.md` under "Contracts" and are agreed with Riyansh.
- Messages follow the tone rules in `DESIGN.md`; UI follows `DESIGN.md` and passes `skills/visual-qa.md`.
