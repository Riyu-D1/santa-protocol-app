-- Draw commits may need to exclude members who are still globally opted out.
-- Removing those player rows must happen in the same transaction as the draw:
-- otherwise a crash can leave either a committed draw with unsafe membership or
-- removed members with no draw at all.

create or replace function public.engine_perform_draw_v2(
  p_game_id uuid,
  p_assignments jsonb,
  p_drawn_at timestamptz,
  p_removed_player_ids uuid[] default '{}'::uuid[]
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_game public.games%rowtype;
begin
  update public.games
  set state = 'DRAWN', drawn_at = p_drawn_at, version = version + 1
  where id = p_game_id and state = 'OPEN'
  returning * into v_game;

  if not found then
    return null;
  end if;

  update public.players
  set state = 'LEFT', left_at = p_drawn_at
  where game_id = p_game_id
    and id = any(p_removed_player_ids);

  insert into public.assignments (game_id, giver_id, receiver_id, seed, drawn_at)
  select p_game_id, item.giver_id, item.receiver_id, item.seed, p_drawn_at
  from jsonb_to_recordset(p_assignments) as item(giver_id uuid, receiver_id uuid, seed text);

  select * into v_game from public.games where id = p_game_id;
  return to_jsonb(v_game);
end;
$$;

revoke all on function public.engine_perform_draw_v2(uuid, jsonb, timestamptz, uuid[]) from public, anon, authenticated;
