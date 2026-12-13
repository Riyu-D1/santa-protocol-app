-- Erase the normalised handle as well as the display handle.
--
-- The original privacy_erase_handle predates players.handle_normalised. Without
-- this replacement, DELETE ME removed the visible handle but left the exact
-- normalised handle behind in the indexed lookup column.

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

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'gift_ideas'
  ) then
    update public.gift_ideas
    set title = '[deleted]', why = '[deleted]', url = null
    where receiver_id = any(player_ids) or giver_id = any(player_ids);
  end if;

  update public.players
  set handle = 'deleted:' || id::text,
      handle_normalised = null,
      display_name = 'deleted',
      dm_chat_id = null,
      state = 'LEFT'
  where id = any(player_ids);
  get diagnostics players_blanked = row_count;

  return jsonb_build_object(
    'players', players_blanked,
    'wishes', wishes_deleted,
    'messages', messages_deleted,
    'assignments', assignments_deleted,
    'games', coalesce(array_length(game_ids, 1), 0)
  );
end;
$$;

revoke all on function public.privacy_erase_handle(text) from public, anon, authenticated;
