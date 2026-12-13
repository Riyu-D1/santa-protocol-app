-- Scrub duplicated handle material during erasure/retention.
--
-- players.handle/hash/last4 are not the only copies of the host's handle:
-- games.host_handle duplicates it for routing. Terminal-game retention must
-- clear that copy as well as provider chat/token references. Rate windows and
-- deletion-audit rows age out with the rest of operational metadata.

create or replace function public.privacy_erase_handle(target_handle text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  player_ids uuid[];
  game_ids uuid[];
  wishes_deleted int := 0;
  messages_deleted int := 0;
  assignments_deleted int := 0;
  exclusions_deleted int := 0;
  players_blanked int := 0;
begin
  select array_agg(id) into player_ids
  from public.players
  where handle = target_handle or handle_normalised = target_handle;

  if player_ids is null or array_length(player_ids, 1) is null then
    return jsonb_build_object('players', 0);
  end if;

  select array_agg(distinct game_id) into game_ids
  from public.players
  where id = any(player_ids);

  delete from public.wishes where player_id = any(player_ids);
  get diagnostics wishes_deleted = row_count;

  delete from public.messages where player_id = any(player_ids);
  get diagnostics messages_deleted = row_count;

  delete from public.assignments where giver_id = any(player_ids) or receiver_id = any(player_ids);
  get diagnostics assignments_deleted = row_count;

  delete from public.exclusions where player_a = any(player_ids) or player_b = any(player_ids);
  get diagnostics exclusions_deleted = row_count;

  update public.gift_ideas
  set title = '[deleted]', why = '[deleted]', url = null
  where receiver_id = any(player_ids) or giver_id = any(player_ids);

  update public.players
  set handle = 'deleted:' || id::text,
      handle_normalised = null,
      display_name = 'deleted',
      dm_chat_id = null,
      handle_hash = null,
      handle_last4 = null,
      state = 'LEFT'
  where id = any(player_ids);
  get diagnostics players_blanked = row_count;

  return jsonb_build_object(
    'players', players_blanked,
    'wishes', wishes_deleted,
    'messages', messages_deleted,
    'assignments', assignments_deleted,
    'exclusions', exclusions_deleted,
    'games', coalesce(array_length(game_ids, 1), 0)
  );
end;
$$;

revoke all on function public.privacy_erase_handle(text) from public, anon, authenticated;

create or replace function public.run_retention(p_now timestamptz default now())
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_cutoff timestamptz := p_now - interval '30 days';
  v_webhook integer := 0;
  v_inbound integer := 0;
  v_outbox integer := 0;
  v_tasks integer := 0;
  v_jobs integer := 0;
  v_help integer := 0;
  v_routes integer := 0;
  v_unmatched integer := 0;
  v_rate_events integer := 0;
  v_send_windows integer := 0;
  v_deletion_requests integer := 0;
  v_games integer := 0;
  v_wishes integer := 0;
  v_messages integer := 0;
  v_assignments integer := 0;
  v_exclusions integer := 0;
  v_guardian integer := 0;
  v_runs integer := 0;
  v_agent_events integer := 0;
  v_players integer := 0;
begin
  delete from public.webhook_events where received_at < v_cutoff;
  get diagnostics v_webhook = row_count;

  delete from public.inbound_jobs where created_at < v_cutoff;
  get diagnostics v_inbound = row_count;

  delete from public.outbox where created_at < v_cutoff;
  get diagnostics v_outbox = row_count;

  delete from public.scheduled_tasks where created_at < v_cutoff and status in ('done', 'dead');
  get diagnostics v_tasks = row_count;

  delete from public.jobs where created_at < v_cutoff and status in ('done', 'failed', 'dead');
  get diagnostics v_jobs = row_count;

  delete from public.engine_help_replies where created_at < v_cutoff;
  get diagnostics v_help = row_count;

  delete from public.engine_pending_routes where updated_at < v_cutoff;
  get diagnostics v_routes = row_count;

  delete from public.engine_unmatched_phrases where created_at < v_cutoff;
  get diagnostics v_unmatched = row_count;

  delete from public.rate_limit_events where created_at < v_cutoff;
  get diagnostics v_rate_events = row_count;

  delete from public.send_windows where updated_at < v_cutoff;
  get diagnostics v_send_windows = row_count;

  delete from public.deletion_requests where created_at < v_cutoff;
  get diagnostics v_deletion_requests = row_count;

  with doomed as (
    select id from public.games
    where purged_at is null
      and (
        (finished_at is not null and finished_at < v_cutoff)
        or (cancelled_at is not null and cancelled_at < v_cutoff)
      )
  ),
  del_wishes as (delete from public.wishes where game_id in (select id from doomed) returning 1),
  del_messages as (delete from public.messages where game_id in (select id from doomed) returning 1),
  del_assignments as (delete from public.assignments where game_id in (select id from doomed) returning 1),
  del_exclusions as (delete from public.exclusions where game_id in (select id from doomed) returning 1),
  del_guardian as (delete from public.guardian_events where game_id in (select id from doomed) returning 1),
  del_runs as (delete from public.agent_runs where game_id in (select id from doomed) returning 1),
  del_agent_events as (delete from public.agent_events where game_id in (select id from doomed) returning 1),
  del_engine_flags as (delete from public.engine_game_flags where game_id in (select id from doomed) returning 1),
  del_engine_cancel as (delete from public.engine_cancel_confirmations where game_id in (select id from doomed) returning 1),
  del_engine_routes as (delete from public.engine_pending_routes where game_id in (select id from doomed) returning 1),
  redact_ideas as (
    update public.gift_ideas set title = '[deleted]', why = '[deleted]', url = null
    where game_id in (select id from doomed) returning 1
  ),
  anonymised as (
    update public.players
    set handle = 'deleted:' || id::text,
        handle_normalised = null,
        display_name = 'deleted',
        dm_chat_id = null,
        handle_hash = null,
        handle_last4 = null
    where game_id in (select id from doomed)
      and handle <> 'deleted:' || id::text
    returning 1
  ),
  marked as (
    update public.games
    set purged_at = p_now,
        host_handle = null,
        group_chat_id = null,
        group_ref = null,
        viewer_token_hash = null
    where id in (select id from doomed)
    returning 1
  )
  select
    (select count(*) from del_wishes),
    (select count(*) from del_messages),
    (select count(*) from del_assignments),
    (select count(*) from del_exclusions),
    (select count(*) from del_guardian),
    (select count(*) from del_runs),
    (select count(*) from del_agent_events),
    (select count(*) from anonymised),
    (select count(*) from marked)
  into v_wishes, v_messages, v_assignments, v_exclusions, v_guardian, v_runs, v_agent_events, v_players, v_games;

  return jsonb_build_object(
    'webhook_events', v_webhook,
    'inbound_jobs', v_inbound,
    'outbox', v_outbox,
    'scheduled_tasks', v_tasks,
    'jobs', v_jobs,
    'engine_help_replies', v_help,
    'engine_pending_routes', v_routes,
    'engine_unmatched_phrases', v_unmatched,
    'rate_limit_events', v_rate_events,
    'send_windows', v_send_windows,
    'deletion_requests', v_deletion_requests,
    'games_purged', v_games,
    'wishes', v_wishes,
    'messages', v_messages,
    'assignments', v_assignments,
    'exclusions', v_exclusions,
    'guardian_events', v_guardian,
    'agent_runs', v_runs,
    'agent_events', v_agent_events,
    'players_blanked', v_players
  );
end;
$$;

-- Keep the stable privacy sweep wrapper pointed at this canonical function.
create or replace function public.privacy_retention_sweep()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return public.run_retention(now());
end;
$$;

revoke all on function public.run_retention(timestamptz) from public, anon, authenticated;
revoke all on function public.privacy_retention_sweep() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.privacy_erase_handle(text) to service_role';
    execute 'grant execute on function public.run_retention(timestamptz) to service_role';
    execute 'grant execute on function public.privacy_retention_sweep() to service_role';
  end if;
end;
$$;
