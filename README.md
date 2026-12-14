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

## Local demo and rehearsal (no credentials needed)

The app runs a full game locally without Supabase, Linq or AI keys. When
`DATABASE_CLIENT=fake` is set — or, outside production, when the Supabase
variables are simply absent — every database read and write goes to one shared
in-memory DEMO database (`lib/db/fake.ts`), so the admin console, API routes
and pages all see the same games. Production never falls back implicitly:
without Supabase credentials it fails closed, exactly as before.

```sh
# run the app with the fake DEMO database
DATABASE_CLIENT=fake DEMO_MODE=true ADMIN_TOKEN=local-demo pnpm dev
# open http://localhost:3000/admin, unlock with `local-demo`, Start demo game
# open http://localhost:3000/status for DEMO-labelled database counts
```

`pnpm rehearse:local` drives the real game engine (webhook processor,
conductor, interviewer, gift scout, treasurer, Santa reveal) end to end
against the fake database, with the Linq API and AI models mocked in-process.
Nothing is sent over the network. It proves the JOIN flow, duplicate-text
idempotence, late-joiner refusal, odd-player draws, a player leaving after the
draw, MOCK payments and reveal ordering, and exits non-zero if any beat fails.
It needs no environment variables and runs in CI.

`pnpm rehearse` is the separate black-box rehearsal: it drives a running
server over HTTP and verifies rows in a real Supabase project, so it does need
credentials.

## Shared contracts

Start with `AGENTS.md`, `CONTRACTS.md`, `WINDOWS.md`, `TEAM.md`, `APIS.md` and `DESIGN.md`. Shared database and event types live in `lib/types/`; server-side database helpers live in `lib/db/`. Only W0 edits those folders and `supabase/migrations/`.

The current home page is a scaffold placeholder. W5 replaces it with the public landing page.

## Elf Workshop (`/live/[code]`)
The live page is a full-width React Three Fiber scene (`app/live/_components/workshop/`), loaded with `next/dynamic` and `ssr: false` so three.js stays in an async chunk. Mobile, low-power devices and `prefers-reduced-motion` get the 2D version (`Workshop2D.tsx`). Every beat comes from a real `agent_events` row or `view.revealed`; MOCK games carry a DEMO DATA badge.

Assets: every 3D prop, bot, tree and gift is built procedurally in code. No third-party models, textures, HDRs or fonts are loaded, so there is nothing to credit under CC-BY.

Run `E2E_PORT=3217 pnpm test:e2e` when port 3000 is busy.

## AI replies (`lib/ai`)

User-facing reply text goes through `reply()` in `lib/ai`. Nebius Token Factory is first, at `https://api.tokenfactory.nebius.com/v1/` (`NEBIUS_BASE_URL`). The model id is the live catalogue id in `NEBIUS_MODEL_ID` (the deprecated alias is `NEBIUS_TEXT_MODEL`). OpenAI (`OPENAI_MODEL`) is only the fallback after a 4 second timeout. Vision stays on `NEBIUS_VISION_MODEL`. Voice notes use `OPENAI_TRANSCRIBE_MODEL`.

`GET /api/ai/telemetry` returns the latest real completions. `<NebiusModelBadge />` in `components/nebius/` renders `model-id | latency ms | tok/s` from that telemetry. Nothing in the badge is hardcoded.

## Luxor Power-Up: how to verify real execution

The Gift Scout Luxor adapter lives in `lib/agents/giftscout/luxor/`. The public demo is `/luxor`, its API is `app/api/luxor/run/route.ts`, and the fixed guest script is written to the sandbox as `/home/tenki/giftscout-search.cjs`. The wish, budget and currency are written separately as `/home/tenki/giftscout-input.json`; user input is never interpolated into a shell command.

Offline, or when `LUXOR_API_KEY` is missing or invalid, the demo uses the deterministic mock and labels it `SIMULATED (mock, no Luxor sandbox)`. This is the default in `.env.example`:

```sh
LUXOR_MODE=mock
pnpm dev
# open http://localhost:3000/luxor
```

Use Node.js 22 or newer because `@luxorai/sandbox` declares that engine. To verify real execution, add the workspace key only to the server environment (never the browser, source, logs or chat), then run live:

```sh
LUXOR_API_KEY=lx_...   # server-side secret only
LUXOR_MODE=live
pnpm dev
# open http://localhost:3000/luxor
```

A live run shows a red `LIVE Luxor sandbox` badge, the real Luxor sandbox session id, and the step log with timings for `create_sandbox`, `write_script`, `write_input`, `exec_search`, `read_results` and `terminate`. The server log records the same session id, command names, exit codes and durations, never the API key. The adapter caps the whole run at 45 seconds and calls `session.close()` in `finally`; the guest VM itself is created with a 120 second maximum duration.

30-second judge walkthrough:

1. Open `/luxor` (5s). Point out the pre-filled wish `likes hiking, hates clutter` and GBP 20 budget.
2. Press `Run in Luxor sandbox` (5s). While it runs, explain that the only input channel is a JSON file and the script is fixed.
3. When the result arrives (10s), show the `LIVE` badge, session id and timing for every step.
4. Show the three cards and read the plain-English explanation: it names the runtime inside the VM, what it searched for, why the picks matched, and the product-data source (10s).
5. If a judge wants proof of failure handling, stop outbound access or use the mock failure fixture in tests; the UI shows the first failed step, exit code, stderr summary, and whether cleanup terminated the session.

The product search inside the fixed script tries public sample catalogue endpoints and falls back to a curated catalogue embedded in that script. Treat prices and URLs as hackathon demo estimates, not a checkout integration.
