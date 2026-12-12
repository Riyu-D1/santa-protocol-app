# Parallel Devin windows (two builders)

One app repo (an empty repo created by Riyansh on the day; W0 scaffolds it). One Devin session per window. Each window works on its own branch, opens small PRs, and **only edits its own folders**. Anything needed elsewhere goes in `HANDOFF.md` (append-only, one section per window) or is agreed in CONTRACTS.md first. Ownership between the two people is in `TEAM.md`.

Stack: Next.js (App Router) + TypeScript, Vercel, Supabase Postgres, Vercel AI SDK / OpenAI SDK for OpenAI and Nebius, Vitest, Tailwind.

| Window | Person | Branch prefix | Owns (folders) | Delivers |
|---|---|---|---|---|
| **W0 Scaffold** (first, ~30 min) | A: Riyansh | `a/w0-` | `/` config files, `lib/types/`, `lib/db/`, `supabase/migrations/`, `lib/config/`, `.github/`, `README.md` stub, `HANDOFF.md` | Next.js app, Vercel deploy, DB schema from CONTRACTS.md, typed events, db helpers, env loader, stub agent interfaces, CI; copies `AGENTS.md`, `CONTRACTS.md`, `TEAM.md`, `WINDOWS.md`, `APIS.md`, `DESIGN.md`, `skills/` and `prompts/` into the app repo |
| **W1 Linq + Conductor + Santa** | A: Riyansh | `a/w1-` | `lib/linq/`, `lib/agents/conductor/`, `lib/agents/santa/`, `app/api/linq/`, `app/api/cron/`, `app/api/demo/advance/` | Signed webhook with dedupe (must-have, with test), send wrapper (queue, 30/min, idempotency), group chats, polls, effects, the single `outbound.send()` choke point that calls the Guardian, JOIN, deadlines, reveal with confetti, message copy per DESIGN.md; after the core loop: post-reveal share DM |
| **W2 Matchmaker + Guardian** (pure) | A: Riyansh | `a/w2-` | `lib/agents/matchmaker/`, `lib/guardian/`, `app/api/demo/leak/` | Draw with exclusions, Guardian rule engine, heavy unit and property tests, demo leak route |
| **W3 Interviewer + Gift Scout** | B: Mann (manm15) | `b/w3-` | `lib/agents/interviewer/`, `lib/agents/giftscout/`, `lib/ai/`, `app/api/ai/`, `components/nebius/` | Private DM interviews, Nebius vision on photos, OpenAI transcription of voice notes, wish profiles, gift ideas inside budget |
| **W4 Treasurer** | B: Mann (manm15) | `b/w4-` | `lib/agents/treasurer/`, `app/api/payments/` | Payment requests + agentpay card, payment events, caps, labelled demo-mode fallback, optional Agentcard |
| **W5 Web** | B: Mann (manm15) | `b/w5-` | `app/page.tsx` (landing, replaces W0's placeholder), `app/(site)/`, `app/dashboard/`, `app/live/`, `app/admin/`, `app/api/dashboard/`, `app/api/join-info/`, `app/api/demo/start/`, `components/`, `public/` | Landing page with sms: JOIN link + QR, live view, admin/demo dashboard, real outside-user counter, the three wow moments, visual QA screenshots; after the core loop: `?ref` landing state and referrals tile |

## Dependency rules
- Everyone imports shared types from `lib/types/`. Only W0's session edits it, migrations or `lib/db/` (PR titled `contracts:`).
- Agents never call Linq directly. They return `OutboundIntent`s or call `outbound.send()` (W1). Only W1 touches Linq.
- Agents read tables only through the typed helpers in `lib/db/`.
- Until W0 lands, Part B builds on labelled mocks and stubs inside its own folders.
- Visual direction is `DESIGN.md` for everyone; skills per window are listed in `skills/README.md`.

## Start order
1. 10:00: W0 and W2 (A); W3, W4 and W5 (B), all in parallel. B uses labelled mocks until W0 merges.
2. ~10:30: W0 merged, W1 (A) starts from `main`. B rebases its mocks onto the real types.

## Merge order
W0 -> W2 -> W1 -> W3 -> W5 -> W4. Either person opens PRs; **only Riyansh merges, after his explicit yes on that PR**. Rebase before merge. CI green. UI PRs include visual QA screenshots.

## Integration checkpoints (London)
- **11:00** contract freeze.
- **13:00** JOIN round-trip; Matchmaker + Guardian merged; B's Interviewer works on mocks; landing draft.
- **15:00** full loop wired on 3 phones; W3 merged with Nebius vision; dashboard on real DB.
- 15:00-16:00 2/2/1 gate (SUBMIT.md).
- **16:30** integration freeze: payments card (or labelled demo), reveal, Guardian demo, README.

## Priority
- **Must-have:** webhook dedupe and idempotency in W1 (CONTRACTS.md section 9a), with the test "same event twice = one action, one reply".
- **After the core loop works:** the "Start your own Secret Santa" share hook (CONTRACTS.md section 9b). W1 sends the post-reveal DM with the `?ref=<ref_code>` link; W5 makes the landing page read `?ref` and adds the referrals tile. Never at the cost of the core loop.

## Window hygiene
- Small PRs (under ~400 lines when possible). Title format `A/W1: short description` or `B/W3: short description`.
- Each PR states: what runs, how it was tested, what's mocked.
- If blocked on another window, write the question in `HANDOFF.md` and carry on with a stub.
- Only W0 owns Vercel config; other windows use preview deploys.
- Scripts live in the folder of the window that writes them (e.g. W1's `scripts/register-webhook` under `lib/linq/`, W3's `scripts/smoke-vision` under `lib/ai/`), so no window has to edit a shared root `scripts/` folder.
