-- Down path for 20261213101000_ws_a_state_mapping.sql.
-- Exact rollback is possible when 20261213100500_ws_a_state_backup.sql ran
-- before the mapping (the normal pre-launch migration order). Rows without a
-- backup row — for example games created after the migration — fall back to
-- the closest legacy state. Additive columns and tables are retained so no
-- data is lost; destructive rollback requires explicit human approval.

alter table public.games drop constraint games_state_check;
alter table public.games add constraint games_state_check
  check (state in ('DRAFT', 'OPEN', 'POLLING', 'LOCKED', 'DRAWN', 'INTERVIEWING', 'COLLECTING', 'READY', 'REVEALED', 'CLOSED', 'CANCELLED', 'EXPIRED'));

update public.games g
set state = b.prior_state
from public.games_state_pre_public_v1_backup b
where b.game_id = g.id;

-- Rows created after the forward migration have no pre-mapping state. FINISHED
-- and CANCELLED both become CLOSED, the only terminal catch-all in the old
-- lifecycle; DRAWN and OPEN already exist in the old enum.
update public.games g
set state = 'CLOSED'
where not exists (
  select 1 from public.games_state_pre_public_v1_backup b where b.game_id = g.id
)
  and g.state in ('FINISHED', 'CANCELLED');
