-- Down path for 20261213100000_ws_a_core_schema.sql.
-- Non-destructive by default (docs/MIGRATION-PLAN.md): restores the old
-- outbox status constraint and drops the helper functions, but keeps the new
-- columns, tables and indexes so no data is lost. Destructive drops require
-- explicit human approval; they are commented out below.

alter table public.outbox drop constraint outbox_status_check;
-- Rows in the new statuses would violate the old constraint; fail loudly
-- rather than losing them if any exist.
do $$
begin
  if exists (select 1 from public.outbox where status in ('sending', 'dead')) then
    raise exception 'outbox rows in new statuses exist; resolve them before rolling back';
  end if;
end $$;
alter table public.outbox add constraint outbox_status_check
  check (status in ('queued', 'sent', 'failed'));

drop function if exists public.run_retention(timestamptz);
drop function if exists public.acquire_game_lock(uuid);

-- Destructive remainder, only with explicit human approval:
-- drop table if exists public.send_windows;
-- drop table if exists public.opt_outs;
-- drop table if exists public.scheduled_tasks;
-- drop table if exists public.inbound_jobs;
-- alter table public.outbox drop column if exists next_attempt_at, drop column if exists claimed_at, drop column if exists provider, drop column if exists recipient_hash;
-- alter table public.players drop column if exists handle_normalised, drop column if exists name_set_at;
-- alter table public.games drop column if exists host_handle, drop column if exists version, drop column if exists finished_at, drop column if exists cancelled_at, drop column if exists viewer_token_hash, drop column if exists purged_at;
