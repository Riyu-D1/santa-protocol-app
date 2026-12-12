# Deploying Santa Protocol to a fresh project

This is the exact path to a brand-new deployment: a new Vercel project plus a new Supabase project. Nothing here requires the original hackathon infrastructure.

You will need accounts on Vercel, Supabase and GitHub (all free tiers work), and — only when you are ready to text real people — a messaging provider account (Linq or Twilio). You can deploy and click-test everything with `MESSAGING_PROVIDER=fake` before spending anything.

## 1. Create the Supabase project

1. In Supabase, create a new project. Pick a region close to your players and save the database password.
2. In **Project Settings → API**, note the project URL, the anon key and the service-role key.
3. Apply the migrations in `supabase/migrations/` to the new project, in filename order. Either:
   - use the Supabase CLI: `supabase link --project-ref <ref>` then `supabase db push`, or
   - paste each migration into the SQL editor in order.
4. Never run migrations against a project you do not own, and test migrations on a branch database first.

## 2. Create the Vercel project

1. Import the GitHub repository into Vercel as a new project. Framework preset: Next.js. No build overrides are needed.
2. Add every environment variable listed in [`.env.example`](../.env.example) in **Project Settings → Environment Variables**. At minimum for a first boot:

   | Variable | Example (fake — use your own) |
   | --- | --- |
   | `SUPABASE_URL` | `https://abcdefgh.supabase.co` |
   | `SUPABASE_ANON_KEY` | from Supabase API settings |
   | `SUPABASE_SERVICE_ROLE_KEY` | from Supabase API settings — server-side only |
   | `DATABASE_URL` | `postgresql://postgres:***@db.abcdefgh.supabase.co:5432/postgres` |
   | `MESSAGING_PROVIDER` | `fake` for the first deploy |
   | `PAYMENTS_MODE` | `none` |
   | `NEXT_PUBLIC_APP_URL` | `https://your-app.vercel.app` |
   | `NEXT_PUBLIC_JOIN_NUMBER` | `+15550001234` once you have a real line |
   | `CRON_SECRET` | any long random string |
   | `ADMIN_TOKEN` | any long random string |
   | `PHONE_ENC_KEY` | 64 random hex chars |

3. Deploy. The landing page should load, `/api/health` should return ok, and the rest of the game runs against the fake provider.

## 3. Wire the sweep cron

The job queue drives the game; the cron is only a backstop sweep. In GitHub, add a `CRON_SECRET` repository secret matching the Vercel value and update the URL in `.github/workflows/tick.yml` to your deployment, or configure a Vercel cron hitting `GET /api/cron/tick` with header `Authorization: Bearer <CRON_SECRET>` every 15 minutes.

## 4. Connect a real messaging provider

Only when you are ready to text real people.

### Linq (iMessage + SMS)

1. Get a line and API key from Linq, then set `MESSAGING_PROVIDER=linq`, `LINQ_API_KEY`, `LINQ_FROM_NUMBER` and `NEXT_PUBLIC_JOIN_NUMBER` to the line's E.164 number.
2. Create a webhook subscription pointing at `https://your-app.vercel.app/api/linq/webhook` and store the returned signing secret in `LINQ_WEBHOOK_SECRET`.
3. Text the line once from your own phone — providers require people to text first before the line can reply.

### Twilio (SMS/MMS)

1. Buy a number, then set `MESSAGING_PROVIDER=twilio` plus `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM_NUMBER`.
2. Point the number's inbound webhook at your deployment's webhook route.
3. Group chats are emulated by fan-out with a `[Santa · ABCD]` thread label — this is expected on plain SMS.

### A human must do (legal registration)

- **US:** A2P 10DLC brand and campaign registration before sending application-to-person SMS at any volume. Without it carriers filter or block messages.
- **UK:** alphanumeric sender IDs are being phased out for application-to-person traffic; use a virtual number and follow the Ofcom/PSA rules on consent and STOP handling.
- Everywhere: only text people who texted you first, honour STOP immediately, include opt-out wording in the first message. The app does all three; registration is still on you.

## 5. Optional extras

- **AI features:** set `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` to any OpenAI-compatible endpoint. Without them the game still works end to end; AI features fall back to deterministic behaviour.
- **Payments:** leave `PAYMENTS_MODE=none` (players self-report "bought ✅"; nobody handles money). To enable the optional shared pot, set `stripe` and add `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET`.
- **Observability:** set `SENTRY_DSN` or `OTEL_EXPORTER_OTLP_ENDPOINT` to turn on error and trace collection.

## 6. Smoke-test the deployment

1. Open the landing page — the QR code and "Text JOIN" button should point at your line.
2. With `MESSAGING_PROVIDER=fake` (or after texting first from a real phone), walk one game end to end: JOIN, three players, budget poll, lock, private matches, reminders.
3. Check `/api/health` — it verifies the database, the queue and the provider.
4. `DELETE ME` from a test phone and confirm the data is gone.
