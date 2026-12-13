do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'revoke execute on function public.acquire_game_lock(uuid) from service_role';
    execute 'revoke execute on function public.run_retention(timestamptz) from service_role';
    execute 'revoke execute on function public.privacy_retention_sweep() from service_role';
    execute 'revoke execute on function public.privacy_erase_handle(text) from service_role';
    execute 'revoke execute on function public.engine_list_memberships(text) from service_role';
    execute 'revoke execute on function public.engine_perform_draw(uuid, jsonb, timestamptz) from service_role';
    execute 'revoke execute on function public.engine_perform_draw_v2(uuid, jsonb, timestamptz, uuid[]) from service_role';
    execute 'revoke execute on function public.engine_reopen_draw(uuid) from service_role';
  end if;
end;
$$;
