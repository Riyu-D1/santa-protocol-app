-- Public-safe Elf Workshop beats. Summaries must not contain phone numbers,
-- wishlist text, or who drew whom. Service role bypasses RLS; no policies
-- are granted to anon or authenticated.

create table public.agent_events (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  agent text not null check (agent in ('conductor', 'matchmaker', 'interviewer', 'giftscout', 'treasurer', 'guardian', 'santa', 'system')),
  kind text not null check (kind in ('join', 'group_created', 'player_added', 'wishlist', 'search', 'draw', 'budget', 'payment')),
  summary text not null check (char_length(summary) between 1 and 180),
  created_at timestamptz not null default now()
);

create index agent_events_game_created_idx on public.agent_events(game_id, created_at desc);

alter table public.agent_events enable row level security;
