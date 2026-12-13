-- Legacy rows predate name_set_at. Treat real legacy display names as already
-- named so existing players are not asked to rename themselves after the public
-- migration; placeholder and tombstone rows remain unnamed.
update public.players
set name_set_at = created_at
where name_set_at is null
  and nullif(btrim(display_name), '') is not null
  and display_name not in ('New player', 'deleted', 'Deleted user');
