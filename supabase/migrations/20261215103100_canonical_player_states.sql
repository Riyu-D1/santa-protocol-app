-- Canonical player state is only JOINED or LEFT. Legacy intermediate states all
-- represented a participating player, so they map to JOINED before the constraint
-- is tightened. Raw names/handles are untouched.
update public.players
set state = 'JOINED'
where state in ('CONSENTED', 'INTERVIEWED', 'PAID', 'REVEALED');

alter table public.players drop constraint players_state_check;
alter table public.players add constraint players_state_check
  check (state in ('JOINED', 'LEFT'));
