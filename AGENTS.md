# AGENTS.md

This repository is now maintained as a normal single-team product codebase, not as hackathon workstreams.

## Ground rules

- Never commit secrets or real environment values. Read secrets only from environment variables and keep `.env*` gitignored.
- Never invent metrics, users, testimonials, screenshots of real traffic, or test results. Data shown in the product comes from the database at request time or is clearly labelled `MOCK`/`DEMO`.
- Keep the visual identity in `app/globals.css`: light paper/snow, ink text, Santa red as the single accent, Doto/Geist/Geist Mono, and the Elf Workshop with its reduced-motion/2D fallback.
- Do not add telemetry, analytics, tracking pixels, or third-party calls that send user data anywhere other than the configured messaging provider, configured AI provider, and the app's own database.
- Do not change `main` from automation. Feature work belongs on reviewed branches.

## Development

- Install with `pnpm install --frozen-lockfile`.
- Run `pnpm lint`, `pnpm typecheck`, and `pnpm test` before opening a pull request.
- Run the wider gates (`pnpm build`, `pnpm test:e2e`, `pnpm rehearse`, or `pnpm verify` when present) for user-facing, provider, job, or migration changes.

## Architecture map

- Product behavior and commands: `docs/PRODUCT.md` and `docs/COMMANDS.md`.
- System/job architecture: `docs/ARCHITECTURE.md`.
- Messaging provider setup: `docs/PROVIDERS.md`.
- Database migration safety: `docs/MIGRATION-PLAN.md`.
- User-facing texting copy should live in one copy module and follow the concise British English style in `docs/PRODUCT.md`.

## Adding a messaging provider

Implement the provider interface in `lib/messaging/`, add webhook verification and normalization tests with recorded fixtures, document required environment variables in `docs/PROVIDERS.md` and `.env.example`, and never send real messages from tests.
