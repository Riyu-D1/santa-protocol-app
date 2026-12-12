create extension if not exists pgcrypto;

create or replace function public.santa_set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.games (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  organiser_player_id uuid,
  state text not null default 'DRAFT' check (state in ('DRAFT', 'OPEN', 'POLLING', 'LOCKED', 'DRAWN', 'INTERVIEWING', 'COLLECTING', 'READY', 'REVEALED', 'CLOSED')),
  budget_minor integer not null default 0 check (budget_minor >= 0),
  currency text not null default 'usd' check (char_length(currency) = 3),
  exchange_date timestamptz,
  join_deadline timestamptz,
  group_chat_id text,
  budget_poll_message_id text,
  rules_json jsonb not null default '{}'::jsonb check (jsonb_typeof(rules_json) = 'object'),
  is_demo boolean not null default false,
  ref_code text not null unique default encode(gen_random_bytes(16), 'hex'),
  referred_by_game_id uuid references public.games(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  handle text not null,
  display_name text not null,
  dm_chat_id text,
  state text not null default 'JOINED' check (state in ('JOINED', 'CONSENTED', 'INTERVIEWED', 'PAID', 'REVEALED', 'LEFT')),
  consented_at timestamptz,
  is_outside_user boolean not null default true,
  joined_via text not null check (joined_via in ('sms_link', 'manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (game_id, handle)
);

alter table public.games
  add constraint games_organiser_player_id_fkey
  foreign key (organiser_player_id) references public.players(id) on delete set null;

create table public.exclusions (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_a uuid not null references public.players(id) on delete cascade,
  player_b uuid not null references public.players(id) on delete cascade,
  reason text not null check (reason in ('couple', 'sibling', 'manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (player_a <> player_b),
  check (player_a < player_b),
  unique (game_id, player_a, player_b)
);

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  giver_id uuid not null references public.players(id) on delete cascade,
  receiver_id uuid not null references public.players(id) on delete cascade,
  drawn_at timestamptz not null default now(),
  seed text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (giver_id <> receiver_id),
  unique (game_id, giver_id),
  unique (game_id, receiver_id)
);

create table public.wishes (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  likes text[] not null default '{}'::text[],
  dislikes text[] not null default '{}'::text[],
  sizes_json jsonb not null default '{}'::jsonb check (jsonb_typeof(sizes_json) = 'object'),
  notes text,
  source text not null check (source in ('text', 'photo', 'voice')),
  raw_ref text,
  vision_summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.gift_ideas (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  receiver_id uuid not null references public.players(id) on delete cascade,
  giver_id uuid not null references public.players(id) on delete cascade,
  title text not null,
  why text not null,
  est_price_minor integer not null check (est_price_minor >= 0),
  currency text not null check (char_length(currency) = 3),
  url text,
  source text not null check (source in ('llm', 'search')),
  is_mock boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  purpose text not null check (purpose in ('pot', 'gift')),
  amount_minor integer not null check (amount_minor >= 0),
  currency text not null check (char_length(currency) = 3),
  linq_payment_request_id text unique,
  checkout_url text,
  status text not null default 'requested' check (status in ('requested', 'succeeded', 'canceled', 'expired', 'failed')),
  card_message_id text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.agentcards (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  linq_payment_id text,
  cap_minor integer not null check (cap_minor >= 0),
  status text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid references public.players(id) on delete set null,
  chat_id text not null,
  direction text not null check (direction in ('in', 'out')),
  linq_message_id text,
  kind text not null check (kind in ('text', 'media', 'poll', 'card', 'effect')),
  body_redacted text not null,
  agent text not null check (agent in ('conductor', 'matchmaker', 'interviewer', 'giftscout', 'treasurer', 'guardian', 'santa', 'system')),
  guardian_verdict text not null default 'na' check (guardian_verdict in ('allowed', 'blocked', 'rewritten', 'na')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.guardian_events (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  intended_chat_id text not null,
  intended_text_hash text not null,
  intended_text_redacted text not null,
  rule_id text not null,
  verdict text not null check (verdict in ('allowed', 'blocked', 'rewritten', 'na')),
  reason text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.webhook_events (
  event_id text primary key,
  message_id text unique,
  type text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  status text not null default 'received' check (status in ('received', 'processed', 'failed', 'duplicate')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.polls (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  purpose text not null check (purpose in ('budget', 'date', 'theme')),
  linq_message_id text not null,
  options_json jsonb not null default '[]'::jsonb check (jsonb_typeof(options_json) = 'array'),
  closes_at timestamptz not null,
  result_option_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.outbox (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  chat_id text not null,
  payload_json jsonb not null default '{}'::jsonb check (jsonb_typeof(payload_json) = 'object'),
  not_before timestamptz not null default now(),
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  agent text not null check (agent in ('conductor', 'matchmaker', 'interviewer', 'giftscout', 'treasurer', 'guardian', 'santa', 'system')),
  input_ref text,
  output_summary text,
  model text,
  latency_ms integer check (latency_ms >= 0),
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index players_game_id_idx on public.players(game_id);
create index exclusions_game_id_idx on public.exclusions(game_id);
create index assignments_game_id_idx on public.assignments(game_id);
create index wishes_game_player_idx on public.wishes(game_id, player_id);
create index gift_ideas_game_giver_idx on public.gift_ideas(game_id, giver_id);
create index payments_game_player_idx on public.payments(game_id, player_id);
create index messages_game_created_idx on public.messages(game_id, created_at desc);
create index messages_linq_message_id_idx on public.messages(linq_message_id) where linq_message_id is not null;
create index guardian_events_game_created_idx on public.guardian_events(game_id, created_at desc);
create index webhook_events_message_id_idx on public.webhook_events(message_id) where message_id is not null;
create index polls_game_id_idx on public.polls(game_id);
create index outbox_status_not_before_idx on public.outbox(status, not_before);
create index agent_runs_game_created_idx on public.agent_runs(game_id, created_at desc);

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'games',
    'players',
    'exclusions',
    'assignments',
    'wishes',
    'gift_ideas',
    'payments',
    'agentcards',
    'messages',
    'guardian_events',
    'webhook_events',
    'polls',
    'outbox',
    'agent_runs'
  ]
  loop
    execute format('create trigger %I before update on public.%I for each row execute function public.santa_set_updated_at()', tbl || '_set_updated_at', tbl);
    execute format('alter table public.%I enable row level security', tbl);
  end loop;
end;
$$;
