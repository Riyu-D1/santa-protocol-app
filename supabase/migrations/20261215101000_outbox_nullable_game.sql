-- Compliance replies such as HELP/STOP/DELETE ME can be required before a
-- game exists or after every game row has been erased. They still must use the
-- durable outbox, so outbox rows are allowed to be system-scoped with no game.
alter table public.outbox alter column game_id drop not null;
