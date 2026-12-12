# AGENTS.md

Guidance for coding agents working in this repository.

## Ground rules

- Never commit secrets, tokens, phone numbers used for real testing, or production credentials.
- Never run migrations or destructive scripts against production. Use local fakes or a scratch database.
- Never send real SMS/RCS/iMessage traffic from tests. Use the fake provider or recorded fixtures.
- Keep user-facing claims honest: label demo or mock data clearly and never invent metrics or testimonials.
- Do not add analytics, tracking pixels, or third-party telemetry.

## Architecture boundaries

- Core conversation/domain code must not import concrete messaging adapters. Use the provider-neutral `lib/messaging` interface.
- Messaging providers are configured with `MESSAGING_PROVIDER` and implement the same capability-reporting interface.
- Plain-text messaging is the portable baseline; provider-native groups, polls, effects, or cards are progressive enhancements only.
- The canonical lifecycle is `OPEN -> DRAWN -> FINISHED`, plus `CANCELLED`.
- Payments/pots and budget voting are experimental and must stay behind their feature flags unless deliberately reintroduced with product review.

## Privacy and safety

- Public web routes must not expose phone numbers, participant UUIDs, private message text, AI descriptions, wish-list details, or assignments.
- STOP/START/HELP/DELETE ME behaviour is contractual. Treat compliance code as safety-critical.
- Redact handles and secrets in logs. Do not log message bodies in production paths.
- Outbound communication must pass through the Guardian.

## Required checks

Before handing off changes, run the narrowest relevant checks first, then as much of the repository verification as the change justifies:

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
pnpm rehearse
```

`pnpm verify` is the aggregate release gate. Document any check you could not run and why.

## Branching

- Do not change `main` while the hackathon judging freeze is in effect.
- Product rewrite work lands on `public-v1` through short-lived reviewed branches.
- Keep pull requests small and focused; update `docs/DECISIONS.md` for durable product or architecture decisions.
