-- Down path for 20261215103100_canonical_player_states.sql. Restores exact
-- legacy player states from the backup captured before canonicalisation.
alter table public.players drop constraint players_state_check;
alter table public.players add constraint players_state_check
  check (state in ('JOINED', 'CONSENTED', 'INTERVIEWED', 'PAID', 'REVEALED', 'LEFT'));

update public.players p
set state = b.prior_state
from public.players_state_pre_public_v1_backup b
where b.player_id = p.id;
