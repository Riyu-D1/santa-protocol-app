# Public v1 progress

## Done

- Created long-lived `public-v1` branch from `main`; `main` has not been modified and nothing has been merged.
- Completed Phase 0 audit in `AUDIT.md`.
- Started four independent workstream sessions for messaging adapters, reliability/state machine, privacy/compliance, and product/docs/quality. Their PRs target `public-v1`; no PR will be merged by Devin.

## Decisions

- The brief simultaneously requires small PRs into `public-v1` and forbids Devin from merging. Default: implement coherent integration work directly on `public-v1` where necessary, keep review PRs unmerged for human review, and record the conflict here rather than blocking.
- Existing hackathon state names will be mapped rather than blindly deleted until migrations and application code move together.
- `pg-boss` is the preferred durable queue direction because the project already uses Supabase Postgres and it can run as a worker library without another paid service. Final justification pending implementation.
- Payment mode `none` should mean players self-report bought status only; no payment requests, checkout links, or money movement should run.

## In progress

- Removing sponsor/hackathon coupling and defining provider-neutral messaging/AI interfaces.
- Implementing reliable state transitions, compliance commands, tests, deployment docs and measurement gates.

## Needs human

- Paid/provider accounts and keys: production messaging provider registration and credentials, AI key, optional Stripe keys.
- Legal review of `/privacy`, `/terms`, and texting consent flow.
- Create the new Vercel and Supabase projects and run migrations there.
- US A2P 10DLC or applicable UK/international sender registration and sender-number procurement.
- Merge review PRs and ultimately merge `public-v1` after the hackathon judging freeze.

## Acceptance evidence

Not yet complete.
