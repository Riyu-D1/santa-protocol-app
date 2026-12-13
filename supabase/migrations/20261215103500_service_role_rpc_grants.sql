-- Server-only RPC execute grants for the Supabase service role.
--
-- The hardening migrations revoked PUBLIC/anon/authenticated access so these
-- security-critical functions cannot be called with the public anon key.
-- PostgREST calls made with the service-role key still authenticate as the
-- `service_role` database role, so they need explicit EXECUTE grants. The
-- role does not exist in a vanilla local Postgres scratch database, hence the
-- conditional block.

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.acquire_game_lock(uuid) to service_role';
    execute 'grant execute on function public.run_retention(timestamptz) to service_role';
    execute 'grant execute on function public.privacy_retention_sweep() to service_role';
    execute 'grant execute on function public.privacy_erase_handle(text) to service_role';
    execute 'grant execute on function public.engine_list_memberships(text) to service_role';
    execute 'grant execute on function public.engine_perform_draw(uuid, jsonb, timestamptz) to service_role';
    execute 'grant execute on function public.engine_perform_draw_v2(uuid, jsonb, timestamptz, uuid[]) to service_role';
    execute 'grant execute on function public.engine_reopen_draw(uuid) to service_role';
  end if;
end;
$$;
