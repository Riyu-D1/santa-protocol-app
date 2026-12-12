-- Down path for 20261213101000_ws_a_state_mapping.sql.
-- Deliberately non-destructive: additive columns and tables are kept so no
-- data is lost; a destructive rollback requires explicit human approval
-- (docs/MIGRATION-PLAN.md).

alter table public.games drop constraint games_state_check;
alter table public.games add constraint games_state_check
  check (state in ('DRAFT', 'OPEN', 'POLLING', 'LOCKED', 'DRAWN', 'INTERVIEWING', 'COLLECTING', 'READY', 'REVEALED', 'CLOSED', 'CANCELLED', 'EXPIRED'));

-- The check keeps CANCELLED/EXPIRED (from the reliability migration) so rows
-- created while migrated do not violate the restored constraint.
-- Map back to the closest old states. FINISHED -> CLOSED (terminal). DRAWN
-- stays DRAWN. CANCELLED games become CLOSED because there is no old
-- cancelled state; their cancelled_at timestamp is preserved in the kept
-- column so a forward re-migration can restore them.
update public.games set state = 'CLOSED' where state in ('FINISHED', 'CANCELLED');
