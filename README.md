# Santa Protocol (app)

Multi-agent Secret Santa run in iMessage via Linq. Built at Merry Shipmas, 12 Dec 2026.

## Development

```sh
pnpm install
pnpm dev
pnpm lint
pnpm typecheck
pnpm test
```

Copy `.env.example` to `.env.local` and ask the relevant owner to add real values through the approved secret settings. Never commit env values.

## Shared contracts

Start with `AGENTS.md`, `CONTRACTS.md`, `WINDOWS.md`, `TEAM.md`, `APIS.md` and `DESIGN.md`. Shared database and event types live in `lib/types/`; server-side database helpers live in `lib/db/`. Only W0 edits those folders and `supabase/migrations/`.

The current home page is a scaffold placeholder. W5 replaces it with the public landing page.
