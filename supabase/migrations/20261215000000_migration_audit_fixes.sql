-- Migration audit fixes (branch public-v1-ws-a-migration-audit). Forward-only:
-- no merged migration is edited. Verified against scratch Postgres in filename
-- order; see PROGRESS.md for the full audit.

-- ---------------------------------------------------------------------------
-- 1. games.state default. The state-mapping migration tightened the check to
--    OPEN/DRAWN/FINISHED/CANCELLED but the column default stayed 'DRAFT' from
--    the initial schema, so every INSERT that does not pass state explicitly
--    violated the constraint. 'OPEN' is the only valid creation state.
-- ---------------------------------------------------------------------------
alter table public.games alter column state set default 'OPEN';

-- ---------------------------------------------------------------------------
-- 2. opt_outs had two columns for the same fact: reenabled_at (core schema)
--    and lifted_at (privacy schema). All application code uses lifted_at.
--    Backfill defensively, then drop the zombie column. Pre-launch there is
--    no production data; the backfill exists for any rehearsal databases.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'opt_outs' and column_name = 'reenabled_at'
  ) then
    execute 'update public.opt_outs set lifted_at = reenabled_at where lifted_at is null and reenabled_at is not null';
    execute 'alter table public.opt_outs drop column reenabled_at';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. suppression_list (trust-safety migration) duplicates opt_outs: same
--    purpose (global do-not-contact keyed by handle hash), but no application
--    code reads or writes it — lib/trust/opt-outs.ts and lib/db/opt-outs.ts
--    both use opt_outs. Dropped pre-launch before any data can accumulate;
--    deletion_requests stays as the audit trail.
-- ---------------------------------------------------------------------------
drop table if exists public.suppression_list;

-- ---------------------------------------------------------------------------
-- 4. Two overlapping retention sweeps landed in parallel with divergent
--    semantics. Canonical rules, applied by the redefined run_retention:
--      - webhook_events / inbound_jobs older than 30 days are deleted
--      - outbox rows older than 30 days are deleted ONLY in terminal statuses
--        (sent/dead): a failed or sending row may still be retried and must
--        never be silently dropped (the privacy sweep's `status <> 'queued'`
--        would have deleted those)
--      - 30 days after FINISHED/CANCELLED: wishes, messages, assignments,
--        guardian events and agent runs are deleted, gift idea text is
--        redacted, player handles/names anonymised as 'deleted:'<id> (the
--        same format privacy_erase_handle uses), rows kept for counts, and
--        games.purged_at set so repeat runs are cheap no-ops.
-- ---------------------------------------------------------------------------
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
  v_games integer := 0;
  v_wishes integer := 0;
  v_messages integer := 0;
  v_assignments integer := 0;
  v_guardian integer := 0;
  v_runs integer := 0;
  v_players integer := 0;
begin
  delete from public.webhook_events where received_at < v_cutoff;
  get diagnostics v_webhook = row_count;

  delete from public.inbound_jobs where created_at < v_cutoff;
  get diagnostics v_inbound = row_count;

  delete from public.outbox where created_at < v_cutoff and status in ('sent', 'dead');
  get diagnostics v_outbox = row_count;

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
  del_guardian as (delete from public.guardian_events where game_id in (select id from doomed) returning 1),
  del_runs as (delete from public.agent_runs where game_id in (select id from doomed) returning 1),
  redact_ideas as (
    update public.gift_ideas set title = '[deleted]', why = '[deleted]', url = null
    where game_id in (select id from doomed) returning 1
  ),
  anonymised as (
    update public.players
    set handle = 'deleted:' || id::text,
        handle_normalised = null,
        display_name = 'deleted',
        dm_chat_id = null
    where game_id in (select id from doomed)
      and handle <> 'deleted:' || id::text
    returning 1
  ),
  marked as (
    update public.games set purged_at = p_now where id in (select id from doomed) returning 1
  )
  select
    (select count(*) from del_wishes),
    (select count(*) from del_messages),
    (select count(*) from del_assignments),
    (select count(*) from del_guardian),
    (select count(*) from del_runs),
    (select count(*) from anonymised),
    (select count(*) from marked)
  into v_wishes, v_messages, v_assignments, v_guardian, v_runs, v_players, v_games;

  return jsonb_build_object(
    'webhook_events', v_webhook,
    'inbound_jobs', v_inbound,
    'outbox', v_outbox,
    'games_purged', v_games,
    'wishes', v_wishes,
    'messages', v_messages,
    'assignments', v_assignments,
    'guardian_events', v_guardian,
    'agent_runs', v_runs,
    'players_blanked', v_players
  );
end;
$$;

-- The privacy sweep is kept as a stable RPC name but is now a thin wrapper
-- over the canonical implementation, so both names can never diverge again.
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
