-- Reliability workstream: durable job queue, extended game states, outbox
-- dead-letter state, webhook replay payload storage.

-- 1. Terminal-ish game states for cancelled and expired games.
alter table public.games drop constraint games_state_check;
alter table public.games add constraint games_state_check
  check (state in ('DRAFT', 'OPEN', 'POLLING', 'LOCKED', 'DRAWN', 'INTERVIEWING', 'COLLECTING', 'READY', 'REVEALED', 'CLOSED', 'CANCELLED', 'EXPIRED'));

-- 2. Outbox dead-letter state: messages that exhausted retries.
alter table public.outbox drop constraint outbox_status_check;
alter table public.outbox add constraint outbox_status_check
  check (status in ('queued', 'sent', 'failed', 'dead'));

-- 3. Webhook events keep the raw payload and an attempt count so a stale or
--    failed event can be reprocessed replay-safe by the sweeper.
alter table public.webhook_events add column if not exists payload_json jsonb;
alter table public.webhook_events add column if not exists attempts integer not null default 0;

-- 4. State machine audit rows.
alter table public.agent_events drop constraint agent_events_kind_check;
alter table public.agent_events add constraint agent_events_kind_check
  check (kind in ('join', 'group_created', 'player_added', 'wishlist', 'search', 'draw', 'budget', 'payment', 'state_transition'));

-- 5. Durable job queue. Jobs are claimed with a compare-and-set update so two
--    runners cannot execute the same job row, and every handler is idempotent
--    on top of that (idempotency keys downstream).
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  payload_json jsonb not null default '{}'::jsonb,
  run_at timestamptz not null default now(),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'dead')),
  attempts integer not null default 0,
  max_attempts integer not null default 8,
  last_error text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index jobs_status_run_at_idx on public.jobs(status, run_at);

create trigger jobs_set_updated_at
  before update on public.jobs
  for each row execute function public.santa_set_updated_at();

alter table public.jobs enable row level security;

-- 6. One budget poll per game: two concurrent auto-start runners cannot both
--    insert the poll row, so vote lookups by Linq message id never split.
create unique index polls_game_purpose_unique on public.polls(game_id, purpose);
