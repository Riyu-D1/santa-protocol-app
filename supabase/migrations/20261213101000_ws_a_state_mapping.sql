-- WS-A state mapping migration: backfills new columns, maps the old ten-state
-- lifecycle onto OPEN/DRAWN/FINISHED/CANCELLED, then tightens the state
-- constraint. Reversible; the down path is in
-- supabase/rollback/20261213101000_ws_a_state_mapping_down.sql.
--
-- Mapping (docs/MIGRATION-PLAN.md):
--   OPEN                                  -> OPEN
--   POLLING/LOCKED/DRAWN/INTERVIEWING/
--   COLLECTING/READY                      -> DRAWN when assignments exist, else OPEN
--   REVEALED/CLOSED                       -> FINISHED
--   DRAFT                                 -> OPEN when the game has players, else CANCELLED
--   CANCELLED/EXPIRED                     -> CANCELLED (EXPIRED is a legacy reliability state)

-- 1. Backfill normalised handles: lowercase emails; digits with a leading +
--    for phone-ish handles. Deterministic and reversible because the raw
--    handle is untouched.
update public.players
set handle_normalised = case
  when handle like '%@%' then lower(handle)
  else '+' || regexp_replace(handle, '\D', '', 'g')
end
where handle_normalised is null;

-- 2. Backfill host_handle from the organiser player.
update public.games g
set host_handle = p.handle_normalised
from public.players p
where g.organiser_player_id = p.id
  and g.host_handle is null;

-- 3. Lifecycle timestamps for terminal old states.
update public.games
set finished_at = updated_at
where state in ('REVEALED', 'CLOSED')
  and finished_at is null;

-- 4. State mapping. POLLING and friends only become DRAWN when the draw
--    actually happened; otherwise the game returns to OPEN so the host can
--    finish setup and draw explicitly.
update public.games
set state = case
  when state = 'OPEN' then 'OPEN'
  when state in ('REVEALED', 'CLOSED') then 'FINISHED'
  when state in ('POLLING', 'LOCKED', 'DRAWN', 'INTERVIEWING', 'COLLECTING', 'READY') then
    case
      when exists (select 1 from public.assignments a where a.game_id = games.id) then 'DRAWN'
      else 'OPEN'
    end
  when state in ('CANCELLED', 'EXPIRED') then 'CANCELLED'
  when state = 'DRAFT' then
    case
      when exists (select 1 from public.players pl where pl.game_id = games.id) then 'OPEN'
      else 'CANCELLED'
    end
  else state
end
where state in ('DRAFT', 'OPEN', 'POLLING', 'LOCKED', 'DRAWN', 'INTERVIEWING', 'COLLECTING', 'READY', 'REVEALED', 'CLOSED', 'CANCELLED', 'EXPIRED');

update public.games
set cancelled_at = updated_at
where state = 'CANCELLED'
  and cancelled_at is null;

-- 5. Tighten the state constraint to the new enum.
alter table public.games drop constraint games_state_check;
alter table public.games add constraint games_state_check
  check (state in ('OPEN', 'DRAWN', 'FINISHED', 'CANCELLED'));
