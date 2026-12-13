# Deploying Santa Protocol

This path creates a fresh deployment: a new Supabase project plus a new Vercel project. It does not depend on the original hackathon infrastructure. Do not use production credentials or run production migrations from an automation session; the human operator owns those steps.

## 1. Create Supabase

1. Create a Supabase project in a region close to the players and save the database password.
2. From **Project Settings → API**, copy the project URL, anon key and service-role key.
3. Apply every file in `supabase/migrations/` in filename order, preferably with the Supabase CLI:

   ```sh
   supabase link --project-ref <project-ref>
   supabase db push
   ```

   Test the same files on a branch or scratch project first. Rollback notes live in `supabase/rollback/` and `docs/MIGRATION-PLAN.md`.

## 2. Create Vercel

1. Import the repository into Vercel as a Next.js project. No build overrides are required.
2. Configure environment variables using the names in [`.env.example`](../.env.example). A safe first deployment uses:

   | Variable | Value |
   | --- | --- |
   | `MESSAGING_PROVIDER` | `fake` |
   | `SUPABASE_URL` | your Supabase project URL |
   | `SUPABASE_ANON_KEY` | your Supabase anon key |
   | `SUPABASE_SERVICE_ROLE_KEY` | your Supabase service-role key |
   | `DATABASE_URL` | your Supabase Postgres connection string |
   | `NEXT_PUBLIC_APP_URL` | your Vercel URL |
   | `NEXT_PUBLIC_JOIN_NUMBER` | a reserved/test number until a real line exists |
   | `PHONE_ENC_KEY` | a long random secret |
   | `HANDLE_HASH_SALT` | a different long random secret |
   | `CRON_SECRET` | a long random secret |
   | `ADMIN_TOKEN` | a long random secret |
   | `FEATURE_POT_PAYMENTS` | `false` |
   | `FEATURE_BUDGET_VOTE` | `false` |

3. Deploy. `/` and `/api/health` should load. The fake provider never sends real texts.

## 3. Scheduler

`/api/jobs/run` is the durable sweep for inbound jobs, outbound backoff, scheduled nudges and retention. The committed `vercel.json` uses a once-daily 06:00 UTC backstop so Hobby deployments can build; minute-level Vercel cron is rejected on that plan. For the production one-minute schedule, either use a Vercel plan that permits it and edit the schedule, or point an external scheduler at:

```sh
curl -H "Authorization: Bearer $CRON_SECRET" https://<your-host>/api/jobs/run
```

The GitHub ticker in `.github/workflows/tick.yml` is only a backstop; update its deployment URL before enabling it.

## 4. Messaging providers

### Fake

Use `MESSAGING_PROVIDER=fake` for rehearsals and provider-independent testing. It never performs network sends.

### Console

Use `MESSAGING_PROVIDER=console` for local development only. It prints redacted outbound messages to stdout.

### Linq

1. Create the line/account manually, then configure `LINQ_API_KEY`, `LINQ_FROM_NUMBER`, `LINQ_WEBHOOK_SECRET` and `NEXT_PUBLIC_JOIN_NUMBER`.
2. Register the webhook as `https://<your-host>/api/webhooks/linq`. The legacy `/api/linq/webhook` remains as a temporary alias for migration only.
3. Respect the provider sandbox constraints: people must text first, first messages must not use links/effects, provider rate limits apply, and webhook deliveries are at-least-once.

### Twilio

1. Create the account/number manually and complete any required sender registration (for example US A2P 10DLC).
2. Configure `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` and `NEXT_PUBLIC_JOIN_NUMBER`.
3. Point inbound messages at `https://<your-host>/api/webhooks/twilio`. If a proxy rewrites the public URL, set `TWILIO_WEBHOOK_URL` exactly as configured in Twilio because it participates in signature validation.
4. Twilio has no native groups or polls; the messaging layer uses portable fan-out texts.

## 5. Optional AI

AI is optional. Without `AI_API_KEY`, the core game must still complete deterministically. To enable constrained intent classification, wishlist structuring, gift ideas, photo descriptions or transcription, configure an OpenAI-compatible endpoint with `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_VISION_MODEL` and `AI_TRANSCRIBE_MODEL`.

## 6. Smoke test

1. Run locally first: `pnpm verify`.
2. On the deployed site, open `/`, `/privacy`, `/terms` and a labelled demo live board.
3. With the fake provider or controlled test numbers, walk a complete game: host JOIN, guests JOIN CODE, names, exclusions, budget/date, draw, wishlist update after draw, STOP/START, CLOSE.
4. Verify `HELP`, `STOP`, `START` and `DELETE ME` before any real launch.
5. Confirm webhook delivery reaches `/api/webhooks/<provider>` and `/api/jobs/run` returns counts rather than an authentication error.
