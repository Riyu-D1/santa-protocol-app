# AGENTS.md: rules for every Devin window

Applies to W0-W5 in the app repo. If a prompt disagrees with this file, this file wins, except that `CONTRACTS.md` wins on data, events, signatures and routes, and `DESIGN.md` wins on look and message tone.

## Before writing code
1. Read `CONTRACTS.md`, `DESIGN.md`, `TEAM.md`, `APIS.md` and your own prompt (`prompts/A/W0.md` ... `prompts/B/W5.md`). UI windows also read `skills/README.md` and the skills it lists for them.
2. Confirm which window you are and which folders you own (table in `WINDOWS.md`).

## Ownership and branches
- Edit only your own folders. Need something elsewhere? Write it in `HANDOFF.md` (append-only, one section per window) and carry on with a labelled stub.
- Only W0's session edits `lib/types/`, `lib/db/` or `supabase/migrations/`. Contract changes go in `HANDOFF.md` under "Contracts"; after the 11:00 freeze only blocking changes agreed by both builders.
- Branch: `a/w0-<topic>`, `a/w1-<topic>`, `a/w2-<topic>` (Part A, Riyansh) or `b/w3-<topic>`, `b/w4-<topic>`, `b/w5-<topic>` (Part B, Mann (manm15)).
- Open a PR into `main`, titled `A/W1: short description` or `B/W3: short description`. Small PRs (under about 400 lines).
- **Never merge.** Only Riyansh merges, after his explicit yes on that PR. Never push to `main` directly.

## Before opening a PR
- `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
- UI changes: run `skills/visual-qa.md` with playwright-cli, desktop 1440x900 and iPhone-sized, and attach the screenshots and checklist.
- The PR says: what runs, how it was tested, what is mocked.

## Secrets and honesty
- No secrets in code, logs, commits, PRs or chat. Read them from env. If one is missing, ask the owner to add it in Devin's secrets settings or Vercel env settings.
- Mock or simulated data is labelled `MOCK` in code and UI. Never fake a payment.
- Never invent numbers, users or results. Counts come from the database.
- Mask phone numbers in logs and on screen. Never show who has who before the reveal.

## Sending messages
- Agents never call Linq directly. They return `OutboundIntent`s for `outbound.send()` (W1), which runs the Guardian first.
- Message text follows `DESIGN.md` "iMessage message tone and format".

## Linq sandbox gotchas (details in `APIS.md`)
- Inbound-first: a person must text the line before it can message them. In groups, every participant must have texted first.
- The first message of a new chat must not contain links or effects. A poll cannot be the first message either.
- 30 messages/min across the whole account, 7,000/day. Queue sends and back off on 429 using `Retry-After`.
- Webhooks arrive at least once: dedupe (CONTRACTS.md section 9a) and return 200 for repeats.
- Polls, effects and payment cards are iMessage only. Use iPhones for the demo.
- Payment requests need Stripe via Linq and only support `usd`; otherwise use the labelled demo mode.
- The sandbox line lasts 7 days from assignment.
