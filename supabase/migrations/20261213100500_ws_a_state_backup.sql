-- Pre-mapping backup for exact lifecycle rollback. This file intentionally
-- sorts before 20261213101000_ws_a_state_mapping.sql, so a database applying
-- the pre-launch migration chain captures each game's original state before
-- the lossy ten-state -> four-state mapping runs.

create table if not exists public.games_state_pre_public_v1_backup (
  game_id uuid primary key references public.games(id) on delete cascade,
  prior_state text not null,
  backed_up_at timestamptz not null default now()
);

alter table public.games_state_pre_public_v1_backup enable row level security;

insert into public.games_state_pre_public_v1_backup (game_id, prior_state)
select id, state from public.games
on conflict (game_id) do nothing;
