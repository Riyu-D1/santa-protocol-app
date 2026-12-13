-- Canonical player state is only JOINED or LEFT. Legacy intermediate states all
-- represented a participating player, so they map to JOINED before the constraint
-- is tightened. Raw names/handles are untouched. The exact pre-mapping state is
-- preserved in a backup table so the down migration can restore it.
create table if not exists public.players_state_pre_public_v1_backup as
select id as player_id, state as prior_state
from public.players;

alter table public.players_state_pre_public_v1_backup enable row level security;
revoke all on table public.players_state_pre_public_v1_backup from public, anon, authenticated;

update public.players
set state = 'JOINED'
where state in ('CONSENTED', 'INTERVIEWED', 'PAID', 'REVEALED');

alter table public.players drop constraint players_state_check;
alter table public.players add constraint players_state_check
  check (state in ('JOINED', 'LEFT'));
