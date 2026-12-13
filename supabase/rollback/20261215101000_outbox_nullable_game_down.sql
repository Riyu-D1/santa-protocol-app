-- Before applying this down migration, remove or reassign any system-scoped
-- rows where public.outbox.game_id is null. The statement intentionally fails
-- if such rows still exist rather than silently deleting compliance evidence.
alter table public.outbox alter column game_id set not null;
