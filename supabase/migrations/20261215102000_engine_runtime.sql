-- Conversation-engine runtime persistence. Additive only; application code
-- remains compatible with rows created before these columns existed.

alter table public.games add column if not exists player_cap integer not null default 30 check (player_cap > 0);
alter table public.games add column if not exists draw_announced_at timestamptz;
alter table public.games add column if not exists drawn_at timestamptz;

alter table public.players add column if not exists last_interaction_at timestamptz;
alter table public.players add column if not exists left_at timestamptz;
alter table public.players add column if not exists reminded_no_name_at timestamptz;

-- Cross-game routing state. Keyed by salted handle hash, never raw handle.
create table if not exists public.engine_pending_routes (
  handle_hash text primary key,
  game_id uuid not null references public.games(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.engine_cancel_confirmations (
  game_id uuid primary key references public.games(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.engine_help_replies (
  id uuid primary key default gen_random_uuid(),
  handle_hash text not null,
  replied_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists engine_help_replies_hash_time_idx on public.engine_help_replies(handle_hash, replied_at desc);

create table if not exists public.engine_unmatched_phrases (
  id uuid primary key default gen_random_uuid(),
  game_id uuid references public.games(id) on delete set null,
  redacted_phrase text not null,
  created_at timestamptz not null default now()
);
create index if not exists engine_unmatched_phrases_created_idx on public.engine_unmatched_phrases(created_at desc);

create table if not exists public.engine_game_flags (
  game_id uuid not null references public.games(id) on delete cascade,
  flag_key text not null,
  flag_value text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (game_id, flag_key)
);

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'engine_pending_routes',
    'engine_cancel_confirmations',
    'engine_game_flags'
  ]
  loop
    execute format('create trigger %I before update on public.%I for each row execute function public.santa_set_updated_at()', tbl || '_set_updated_at', tbl);
  end loop;
end $$;

alter table public.engine_pending_routes enable row level security;
alter table public.engine_cancel_confirmations enable row level security;
alter table public.engine_help_replies enable row level security;
alter table public.engine_unmatched_phrases enable row level security;
alter table public.engine_game_flags enable row level security;

-- Atomically perform the draw: verify the game is still OPEN, insert every
-- assignment, and move it to DRAWN in one database transaction. PostgREST RPC
-- calls run as one transaction, so a failed insert rolls back the state change.
create or replace function public.engine_perform_draw(
  p_game_id uuid,
  p_assignments jsonb,
  p_drawn_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_game public.games%rowtype;
begin
  update public.games
  set state = 'DRAWN', drawn_at = p_drawn_at, version = version + 1
  where id = p_game_id and state = 'OPEN'
  returning * into v_game;

  if not found then
    return null;
  end if;

  insert into public.assignments (game_id, giver_id, receiver_id, seed, drawn_at)
  select p_game_id, item.giver_id, item.receiver_id, item.seed, p_drawn_at
  from jsonb_to_recordset(p_assignments) as item(giver_id uuid, receiver_id uuid, seed text);

  select * into v_game from public.games where id = p_game_id;
  return to_jsonb(v_game);
end;
$$;

-- Atomically reopen an unannounced draw. The drawAnnouncedAt gate is what
-- makes REOPEN impossible after any giver DM has been enqueued.
create or replace function public.engine_reopen_draw(p_game_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_game public.games%rowtype;
begin
  update public.games
  set state = 'OPEN', drawn_at = null, version = version + 1
  where id = p_game_id and state = 'DRAWN' and draw_announced_at is null
  returning * into v_game;

  if not found then
    return null;
  end if;

  delete from public.assignments where game_id = p_game_id;
  select * into v_game from public.games where id = p_game_id;
  return to_jsonb(v_game);
end;
$$;

revoke all on function public.engine_perform_draw(uuid, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.engine_reopen_draw(uuid) from public, anon, authenticated;
