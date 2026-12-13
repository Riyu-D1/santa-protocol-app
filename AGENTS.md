# AGENTS.md

Guidance for coding agents working in this repository.

## Hard rules

- **R2 secrets:** never commit, print, log or paste secrets. Read them only from environment variables. `.env*` files stay gitignored and `.env.example` contains fake values only.
- **R4 honesty:** never invent metrics, users, testimonials, screenshots of real traffic, or test results. Product counters come from the database at request time or are labelled MOCK/DEMO; test claims must cite commands actually run.
- **R6 design:** keep the light paper/snow canvas, ink text, Santa red `#C8102E` as the single accent, Doto/Geist/Geist Mono type system, and the warm 3D Elf Workshop with 2D/reduced-motion fallback. Red is a signal, not a fill; do not replace the look with gradients, glassmorphism or clip-art.
- **R7 data egress:** do not add telemetry, analytics, tracking pixels or third-party calls that send user data anywhere other than the configured messaging provider, configured AI provider and the app's own database.

Additional safety rules:

- Never run migrations or destructive scripts against production. Use local fakes or a scratch database.
- Never send real SMS/RCS/iMessage traffic from tests. Use the fake provider or recorded fixtures.
- Treat HELP/STOP/START/LEAVE/DELETE ME as safety-critical compliance behaviour.
- Redact handles and secrets in logs. Do not log message bodies in production paths.

## Architecture boundaries

- Core conversation/domain code must not import concrete messaging adapters. Use the provider-neutral `lib/messaging` interface.
- Provider adapters live in `lib/messaging/adapters` and are constructed by `lib/messaging/registry.ts`.
- Plain-text messaging is the portable baseline; provider-native groups, polls, effects or cards are progressive enhancements only.
- The canonical lifecycle is `OPEN -> DRAWN -> FINISHED`, plus `CANCELLED`.
- All outbound communication passes through the Guardian and durable outbox.
- Payments/pots and budget voting are experimental legacy flags and remain off by default.

## Where things live

- Text copy: `lib/engine/copy.ts` and `lib/trust/copy.ts`; keep the copy lint constraints green.
- Command parsing/routing: `lib/engine/commands.ts` and `lib/engine/engine.ts`.
- Provider contract: `lib/messaging/types.ts`; adapters in `lib/messaging/adapters`.
- Public-safe live-board shaping: `app/live/_lib/public-view.ts`.
- Design tokens: `app/globals.css`; visual direction: `DESIGN.md`.
- Database migrations: `supabase/migrations` as new files only.
- Product decisions: `docs/DECISIONS.md`; launch gaps: `docs/HUMAN-TODO.md`.

## How to add a messaging provider

1. Implement `MessagingProvider` in `lib/messaging/adapters/<name>.ts` without changing engine code.
2. Add the provider name to the registry and a route in `app/api/webhooks/<name>/route.ts`.
3. Add recorded webhook/signature fixtures and replay tests with no network.
4. Declare capabilities honestly; do not emulate groups/polls inside the adapter when portable fallback belongs in `lib/messaging`.
5. Update `.env.example`, `docs/PROVIDERS.md` and README with fake values/setup only.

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
