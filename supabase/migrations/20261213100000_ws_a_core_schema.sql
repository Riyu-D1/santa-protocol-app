-- WS-A core schema: additive tables, columns, indexes and helper functions
-- for the public product. Everything here is additive or relaxing, so old
-- rows stay valid before the state-mapping migration runs.
--
-- Rollback: supabase/rollback/20261213100000_ws_a_core_schema_down.sql

-- ---------------------------------------------------------------------------
-- games: host, concurrency version, lifecycle timestamps, viewer token, purge
-- ---------------------------------------------------------------------------
alter table public.games add column if not exists host_handle text;
alter table public.games add column if not exists version integer not null default 1;
alter table public.games add column if not exists finished_at timestamptz;
alter table public.games add column if not exists cancelled_at timestamptz;
alter table public.games add column if not exists viewer_token_hash text;
alter table public.games add column if not exists purged_at timestamptz;

-- ---------------------------------------------------------------------------
-- players: normalised handle for lookup, name timestamp
-- ---------------------------------------------------------------------------
alter table public.players add column if not exists handle_normalised text;
alter table public.players add column if not exists name_set_at timestamptz;

-- ---------------------------------------------------------------------------
-- outbox: atomic claim and backoff fields
-- ---------------------------------------------------------------------------
alter table public.outbox add column if not exists next_attempt_at timestamptz;
alter table public.outbox add column if not exists claimed_at timestamptz;
alter table public.outbox add column if not exists provider text;
alter table public.outbox add column if not exists recipient_hash text;
alter table public.outbox drop constraint outbox_status_check;
alter table public.outbox add constraint outbox_status_check
  check (status in ('queued', 'sending', 'sent', 'failed', 'dead'));

-- ---------------------------------------------------------------------------
-- inbound_jobs: normalised webhook events awaiting processing
-- ---------------------------------------------------------------------------
create table if not exists public.inbound_jobs (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  game_id uuid references public.games(id) on delete set null,
  payload_json jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'claimed', 'done', 'failed', 'dead')),
  attempts integer not null default 0 check (attempts >= 0),
  run_at timestamptz not null default now(),
  dedupe_key text unique,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- scheduled_tasks: nudges, auto-finish, retention; replaces in-process timers
-- ---------------------------------------------------------------------------
create table if not exists public.scheduled_tasks (
  id uuid primary key default gen_random_uuid(),
  game_id uuid references public.games(id) on delete cascade,
  kind text not null,
  payload_json jsonb not null default '{}'::jsonb,
  run_at timestamptz not null default now(),
  status text not null default 'queued' check (status in ('queued', 'claimed', 'done', 'failed', 'dead', 'cancelled')),
  attempts integer not null default 0 check (attempts >= 0),
  dedupe_key text unique,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- opt_outs: global suppression keyed by salted handle hash, survives deletion
-- ---------------------------------------------------------------------------
create table if not exists public.opt_outs (
  handle_hash text primary key,
  opted_out_at timestamptz not null default now(),
  reenabled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- send_windows: atomic rate-limit counters per provider and per recipient
-- ---------------------------------------------------------------------------
create table if not exists public.send_windows (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('provider', 'recipient')),
  key text not null,
  window_start timestamptz not null,
  count integer not null default 0 check (count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (scope, key, window_start)
);

-- ---------------------------------------------------------------------------
-- indexes (spec: handle lookup, state/host lookup, due jobs/tasks, outbox)
-- ---------------------------------------------------------------------------
create index if not exists players_handle_idx on public.players(handle);
create index if not exists players_handle_normalised_idx on public.players(handle_normalised);
create index if not exists players_handle_state_idx on public.players(handle, state);
create index if not exists players_handle_normalised_state_idx on public.players(handle_normalised, state);
create index if not exists games_state_idx on public.games(state);
create index if not exists games_host_handle_idx on public.games(host_handle);
create index if not exists outbox_status_next_attempt_idx on public.outbox(status, next_attempt_at);
create index if not exists scheduled_tasks_status_run_at_idx on public.scheduled_tasks(status, run_at);
create index if not exists inbound_jobs_status_created_idx on public.inbound_jobs(status, created_at);

-- triggers + RLS for the new tables, matching the existing tables
create trigger inbound_jobs_set_updated_at
  before update on public.inbound_jobs
  for each row execute function public.santa_set_updated_at();
create trigger scheduled_tasks_set_updated_at
  before update on public.scheduled_tasks
  for each row execute function public.santa_set_updated_at();
create trigger opt_outs_set_updated_at
  before update on public.opt_outs
  for each row execute function public.santa_set_updated_at();
create trigger send_windows_set_updated_at
  before update on public.send_windows
  for each row execute function public.santa_set_updated_at();

alter table public.inbound_jobs enable row level security;
alter table public.scheduled_tasks enable row level security;
alter table public.opt_outs enable row level security;
alter table public.send_windows enable row level security;

-- ---------------------------------------------------------------------------
-- advisory-lock helper. NOTE: pg_advisory_xact_lock is transaction-scoped, and
-- every PostgREST RPC call is its own transaction, so this lock only spans
-- work done inside one RPC call. Cross-statement serialisation in this app is
-- therefore done with optimistic concurrency on games.version; this function
-- exists for single-RPC critical sections and for a future worker that holds
-- real sessions.
-- ---------------------------------------------------------------------------
create or replace function public.acquire_game_lock(p_game_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext(p_game_id::text));
end;
$$;

-- ---------------------------------------------------------------------------
-- retention. Deletes job/webhook/outbox rows older than 30 days; 30 days after
-- a game is FINISHED or CANCELLED, deletes its wishes, messages, assignments,
-- guardian events and agent runs and anonymises player handles/names, keeping
-- the rows themselves so aggregate counts survive. Returns rows affected per
-- step for the job log.
-- ---------------------------------------------------------------------------
create or replace function public.run_retention(p_now timestamptz default now())
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_cutoff timestamptz := p_now - interval '30 days';
  v_webhook integer := 0;
  v_inbound integer := 0;
  v_outbox integer := 0;
  v_games integer := 0;
begin
  delete from public.webhook_events where received_at < v_cutoff;
  get diagnostics v_webhook = row_count;

  delete from public.inbound_jobs where created_at < v_cutoff;
  get diagnostics v_inbound = row_count;

  delete from public.outbox where created_at < v_cutoff and status in ('sent', 'dead');
  get diagnostics v_outbox = row_count;

  with doomed as (
    select id from public.games
    where purged_at is null
      and (
        (finished_at is not null and finished_at < v_cutoff)
        or (cancelled_at is not null and cancelled_at < v_cutoff)
      )
  ),
  del_wishes as (delete from public.wishes where game_id in (select id from doomed) returning 1),
  del_messages as (delete from public.messages where game_id in (select id from doomed) returning 1),
  del_assignments as (delete from public.assignments where game_id in (select id from doomed) returning 1),
  del_guardian as (delete from public.guardian_events where game_id in (select id from doomed) returning 1),
  del_runs as (delete from public.agent_runs where game_id in (select id from doomed) returning 1),
  anonymised as (
    update public.players
    set handle = 'deleted-' || id::text,
        handle_normalised = null,
        display_name = 'deleted'
    where game_id in (select id from doomed)
      and handle <> 'deleted-' || id::text
    returning 1
  ),
  marked as (
    update public.games set purged_at = p_now where id in (select id from doomed) returning 1
  )
  select count(*) into v_games from marked;

  return jsonb_build_object(
    'webhook_events', v_webhook,
    'inbound_jobs', v_inbound,
    'outbox', v_outbox,
    'games_purged', v_games
  );
end;
$$;
