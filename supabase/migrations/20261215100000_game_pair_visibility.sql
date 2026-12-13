-- Pair visibility is host-controlled and hidden by default (final spec 2.6).
-- group_ref is the provider-neutral group identifier used by the messaging
-- layer; the older Linq-specific group_chat_id remains for pre-launch rows.

alter table public.games add column if not exists show_pairs boolean not null default false;
alter table public.games add column if not exists group_ref text;

-- A board must never accidentally expose pairs for existing games.
update public.games set show_pairs = false where show_pairs is null;
