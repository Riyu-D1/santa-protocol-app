-- Trust, safety and privacy schema additions.
--
-- RLS review notes (see PROGRESS.md):
-- - The initial migration already enables row level security on every table
--   and defines no policies, which means default-deny for anon/authenticated
--   roles. All server access uses the service role, which bypasses RLS. That
--   posture is correct for this product (no client-side Supabase access), so
--   these new tables follow the same pattern: RLS enabled, zero policies.
-- - No table exposes raw phone numbers to the anon key because the anon key
--   cannot read anything at all.

-- Global opt-out suppression list. Stores keyed HMAC hashes, never raw numbers.
create table public.suppression_list (
  handle_hash text primary key,
  handle_last4 text not null,
  reason text not null,
  removed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.suppression_list enable row level security;

-- Data-subject deletion audit trail (hashes only, no personal data).
create table public.deletion_requests (
  id uuid primary key default gen_random_uuid(),
  handle_hash text not null,
  source text not null check (source in ('text_command', 'admin_endpoint', 'written_request')),
  requested_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create index deletion_requests_handle_hash_idx on public.deletion_requests(handle_hash);

alter table public.deletion_requests enable row level security;

-- Sliding-window rate limiting rows, one per inbound message.
create table public.rate_limit_events (
  id uuid primary key default gen_random_uuid(),
  handle_hash text not null,
  created_at timestamptz not null default now()
);

create index rate_limit_events_hash_created_idx on public.rate_limit_events(handle_hash, created_at desc);

alter table public.rate_limit_events enable row level security;

-- Purge bookkeeping on games.
alter table public.games add column if not exists purged_at timestamptz;

-- Phone-at-rest columns on players: the raw handle remains during the
-- public-v1 transition (providers need it to send), but new writes should
-- also populate the hash for lookup and last4 for display. App-level AES
-- encryption helpers live in lib/trust/phone-crypto.ts; encrypted storage
-- becomes mandatory once providers resolve recipients via the hash.
alter table public.players add column if not exists handle_hash text;
alter table public.players add column if not exists handle_last4 text;

create index if not exists players_handle_hash_idx on public.players(handle_hash) where handle_hash is not null;
