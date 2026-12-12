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

## AI replies (`lib/ai`)

User-facing reply text goes through `reply()` in `lib/ai`. Nebius Token Factory is first, at `https://api.tokenfactory.nebius.com/v1/` (`NEBIUS_BASE_URL`). The model id is the live catalogue id in `NEBIUS_MODEL_ID` (the deprecated alias is `NEBIUS_TEXT_MODEL`). OpenAI (`OPENAI_MODEL`) is only the fallback after a 4 second timeout. Vision stays on `NEBIUS_VISION_MODEL`. Voice notes use `OPENAI_TRANSCRIBE_MODEL`.

`GET /api/ai/telemetry` returns the latest real completions. `<NebiusModelBadge />` in `components/nebius/` renders `model-id | latency ms | tok/s` from that telemetry. Nothing in the badge is hardcoded.
