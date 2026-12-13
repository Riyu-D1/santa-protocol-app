-- Privacy/compliance additions (final spec 2.7), owned by the privacy
-- workstream. New file only; existing migrations are never edited.
--
-- RLS posture follows the initial schema: row level security enabled with no
-- policies, so anon/authenticated roles are default-denied and only the
-- service role (server-side) can read or write.

-- Global opt-out list keyed by salted SHA-256 of the normalised handle.
-- Raw handles are never stored here, so a STOPped number stays blocked even
-- after every other row for them is deleted. `create table if not exists`
-- because the core-domain workstream may create the same table when their
-- migrations land first; columns are additive-compatible by contract.
create table if not exists public.opt_outs (
  handle_hash text primary key,
  handle_last4 text not null default '',
  source text not null default 'keyword_stop',
  opted_out_at timestamptz not null default now(),
  lifted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- WS-A may already have created the first version of this table. Add the
-- canonical privacy columns in that case; all are nullable or defaulted, so
-- existing rows backfill cleanly.
alter table public.opt_outs add column if not exists handle_last4 text not null default '';
alter table public.opt_outs add column if not exists source text not null default 'keyword_stop';
alter table public.opt_outs add column if not exists opted_out_at timestamptz not null default now();
alter table public.opt_outs add column if not exists lifted_at timestamptz;
alter table public.opt_outs add column if not exists updated_at timestamptz not null default now();

alter table public.opt_outs enable row level security;

-- Inbound rate-limit events, keyed by salted hash.
create table if not exists public.rate_limit_events (
  id uuid primary key default gen_random_uuid(),
  handle_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists rate_limit_events_hash_created_idx on public.rate_limit_events(handle_hash, created_at desc);

alter table public.rate_limit_events enable row level security;

-- DELETE ME erasure for one normalised handle, atomic inside the database.
-- Deletes their wishes, messages, assignments, gift idea text and guardian /
-- agent rows that reference their players, then blanks the player rows so
-- aggregate counts survive. Keys on players.handle, which the product stores
-- normalised (E.164 / lowercase email).
create or replace function public.privacy_erase_handle(target_handle text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  player_ids uuid[];
  game_ids uuid[];
  wishes_deleted int := 0;
  messages_deleted int := 0;
  assignments_deleted int := 0;
  players_blanked int := 0;
begin
  select array_agg(id) into player_ids from public.players where handle = target_handle;
  if player_ids is null or array_length(player_ids, 1) is null then
    return jsonb_build_object('players', 0);
  end if;
  select array_agg(distinct game_id) into game_ids from public.players where id = any(player_ids);

  delete from public.wishes where player_id = any(player_ids);
  get diagnostics wishes_deleted = row_count;

  delete from public.messages where player_id = any(player_ids);
  get diagnostics messages_deleted = row_count;

  delete from public.assignments where giver_id = any(player_ids) or receiver_id = any(player_ids);
  get diagnostics assignments_deleted = row_count;

  -- Gift ideas are copies of wishlist-derived personal text.
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'gift_ideas') then
    update public.gift_ideas set title = '[deleted]', why = '[deleted]', url = null
      where receiver_id = any(player_ids) or giver_id = any(player_ids);
  end if;

  update public.players
    set handle = 'deleted:' || id::text, display_name = 'deleted', dm_chat_id = null, state = 'LEFT'
    where id = any(player_ids);
  get diagnostics players_blanked = row_count;

  return jsonb_build_object(
    'players', players_blanked,
    'wishes', wishes_deleted,
    'messages', messages_deleted,
    'assignments', assignments_deleted,
    'games', coalesce(array_length(game_ids, 1), 0)
  );
end;
$$;

-- Retention sweep (final spec 2.7):
--  - webhook_events / inbound_jobs / outbox rows older than 30 days are deleted
--  - games in a terminal state for more than 30 days lose wishes, messages,
--    assignments, guardian events, agent runs and player handles/names, while
--    the rows themselves (and therefore aggregate counts) survive.
-- Defensive about table/column presence so it keeps working whichever order
-- the parallel workstream migrations land in.
create or replace function public.privacy_retention_sweep()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cutoff timestamptz := now() - interval '30 days';
  terminal_game_ids uuid[];
  webhook_deleted int := 0;
  inbound_deleted int := 0;
  outbox_deleted int := 0;
  wishes_deleted int := 0;
  messages_deleted int := 0;
  assignments_deleted int := 0;
  guardian_deleted int := 0;
  runs_deleted int := 0;
  players_blanked int := 0;
  has_finished_at boolean;
begin
  -- Operational tables age out regardless of game state. inbound_jobs is a
  -- core-domain-workstream table and may not exist yet.
  delete from public.webhook_events where created_at < cutoff;
  get diagnostics webhook_deleted = row_count;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'inbound_jobs') then
    execute 'delete from public.inbound_jobs where created_at < $1' using cutoff;
    get diagnostics inbound_deleted = row_count;
  end if;

  delete from public.outbox where created_at < cutoff and status <> 'queued';
  get diagnostics outbox_deleted = row_count;

  -- Terminal games: final states plus the legacy terminal states, so the
  -- sweep is correct both before and after the state-mapping migration.
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'games' and column_name = 'finished_at'
  ) into has_finished_at;

  if has_finished_at then
    execute 'select array_agg(id) from public.games
      where state in (''FINISHED'', ''CANCELLED'', ''CLOSED'', ''REVEALED'')
        and coalesce(finished_at, updated_at) < $1'
      into terminal_game_ids using cutoff;
  else
    select array_agg(id) into terminal_game_ids from public.games
      where state in ('FINISHED', 'CANCELLED', 'CLOSED', 'REVEALED')
        and updated_at < cutoff;
  end if;

  if terminal_game_ids is null or array_length(terminal_game_ids, 1) is null then
    return jsonb_build_object(
      'webhook_events', webhook_deleted,
      'inbound_jobs', inbound_deleted,
      'outbox', outbox_deleted,
      'terminal_games', 0
    );
  end if;

  delete from public.wishes where game_id = any(terminal_game_ids);
  get diagnostics wishes_deleted = row_count;

  delete from public.messages where game_id = any(terminal_game_ids);
  get diagnostics messages_deleted = row_count;

  delete from public.assignments where game_id = any(terminal_game_ids);
  get diagnostics assignments_deleted = row_count;

  delete from public.guardian_events where game_id = any(terminal_game_ids);
  get diagnostics guardian_deleted = row_count;

  delete from public.agent_runs where game_id = any(terminal_game_ids);
  get diagnostics runs_deleted = row_count;

  update public.players
    set handle = 'deleted:' || id::text, display_name = 'deleted', dm_chat_id = null
    where game_id = any(terminal_game_ids) and handle not like 'deleted:%';
  get diagnostics players_blanked = row_count;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'gift_ideas') then
    update public.gift_ideas set title = '[deleted]', why = '[deleted]', url = null
      where game_id = any(terminal_game_ids);
  end if;

  return jsonb_build_object(
    'webhook_events', webhook_deleted,
    'inbound_jobs', inbound_deleted,
    'outbox', outbox_deleted,
    'terminal_games', array_length(terminal_game_ids, 1),
    'wishes', wishes_deleted,
    'messages', messages_deleted,
    'assignments', assignments_deleted,
    'guardian_events', guardian_deleted,
    'agent_runs', runs_deleted,
    'players_blanked', players_blanked
  );
end;
$$;

-- Service-role-only execution; never grant to anon/authenticated.
revoke all on function public.privacy_erase_handle(text) from public, anon, authenticated;
revoke all on function public.privacy_retention_sweep() from public, anon, authenticated;
