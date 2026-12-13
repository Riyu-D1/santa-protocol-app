-- One-query engine membership lookup: players joined to their games in Postgres.
-- The engine still filters lifecycle state in TypeScript so FINISHED games can
-- serve SHOW PAIRS while deleted/left players are excluded at the database edge.
create or replace function public.engine_list_memberships(p_handle_normalised text)
returns table(player_row jsonb, game_row jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  select to_jsonb(p), to_jsonb(g)
  from public.players p
  join public.games g on g.id = p.game_id
  where p.handle_normalised = p_handle_normalised
    and p.state <> 'LEFT'
  order by g.created_at desc;
$$;

revoke all on function public.engine_list_memberships(text) from public, anon, authenticated;
