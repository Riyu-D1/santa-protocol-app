# Public v1 progress

Canonical progress tracking moved to `docs/PROGRESS.md` under the final public-launch prompt.

Historical note: the Phase 0 audit remains in `AUDIT.md`; product, architecture, migration and human-launch documentation now live in `docs/`.

---

## WS-A core domain and data (branch `public-v1/ws-a-core`, rebased on merged `public-v1`)

Owns `lib/db/`, `lib/types/`, `supabase/migrations/` (new files only), `lib/game/`. Key decisions:

- **States**: authoritative lifecycle in `lib/game/states.ts` — OPEN -> DRAWN -> FINISHED plus CANCELLED from OPEN or DRAWN. `lib/types/enums.ts` keeps the wider legacy enum (plus FINISHED) purely so pre-mapping rows still parse; `lib/game/state-machine.ts` from the merged reliability PR is legacy and will be deleted when WS-C rewires the conductor.
- **Concurrency primitive**: optimistic concurrency on `games.version` + conditional updates (`updateWhere`/`claimRows`/`casUpdate`), not advisory locks. `pg_advisory_xact_lock` is transaction-scoped and every PostgREST RPC is its own transaction, so it cannot span read-verify-write across calls; the `acquire_game_lock` RPC exists for single-RPC critical sections and is documented as such in the migration.
- **Game codes**: 6 characters over a 32-char alphabet without 0/O/1/I (32^6 ≈ 1.07B > 30^6), shared generator in `lib/game/codes.ts`; `lib/db/games.ts` now uses it.
- **Viewer token**: `games.viewer_token_hash` column (hash only, plaintext never stored) rather than a separate table — one token per game, rotated by rewriting the column.
- **Migrations**: `20261213100000_ws_a_core_schema.sql` (additive) and `20261213101000_ws_a_state_mapping.sql` (backfill + mapping + tightened constraint), with non-destructive down paths in `supabase/rollback/`. Timestamps chosen to not collide with the merged `20261213000000_*` migrations (same-version collisions break `supabase migration up`). Never run anywhere; never edit existing migration files. EXPIRED (legacy reliability state) maps to CANCELLED; DRAFT maps to OPEN when players exist else CANCELLED.
- **Retention**: `run_retention(p_now)` SQL function — deletes webhook_events/inbound_jobs older than 30 days, outbox rows older than 30 days *in terminal statuses only* (`sent`/`dead`; deleting a stuck queued row would silently drop a real message), and 30 days after FINISHED/CANCELLED purges wishes/messages/assignments/guardian_events/agent_runs and anonymises player handle/display_name, keeping rows for aggregate counts.
- **opt_outs**: keyed by salted SHA-256 (`HANDLE_HASH_SALT` env) via `lib/db/opt-outs.ts`; plaintext handles of opted-out people are never stored.
- **FakeDatabaseClient** (`lib/db/fake.ts`): in-memory implementation honouring the schema's unique constraints (including composite keys) with 23505-shaped errors, full filter operator semantics, and atomic conditional `updateWhere`/`claimWhere` — the whole engine is testable without Postgres.
- **Zod defaults**: new nullable columns use `z.preprocess(v => v ?? null, ...)` so legacy test clients that don't return the new columns still parse; `table-helper`/`rehearse` schema typing widened to allow input-type variance.

---

## Migration audit (branch `public-v1-ws-a-migration-audit`)

Method: applied every migration in filename order to a scratch Postgres 16 in Docker (with `anon`/`authenticated` roles pre-created, matching Supabase), then exercised the functions with live rows. Findings:

1. **Blocker, fixed**: after the state-mapping migration tightened `games_state_check` to OPEN/DRAWN/FINISHED/CANCELLED, the column default was still `'DRAFT'` from the initial schema, so every game INSERT without an explicit state violated the constraint. Fixed forward in `20261215000000_migration_audit_fixes.sql` (`alter column state set default 'OPEN'`).
2. **opt_outs split-brain, fixed**: both `reenabled_at` (core schema) and `lifted_at` (privacy schema) existed for the same fact; all app code uses `lifted_at`. Backfilled defensively and dropped `reenabled_at`. Final shape: handle_hash PK, handle_last4, source, opted_out_at, lifted_at, timestamps.
3. **Duplicate suppression tables, fixed**: `suppression_list` (trust-safety) duplicated `opt_outs` but no code reads or writes it (`lib/trust/opt-outs.ts` and `lib/db/opt-outs.ts` both use opt_outs). Dropped pre-launch; `deletion_requests` remains the audit trail.
4. **Divergent retention sweeps, fixed**: `run_retention` and `privacy_retention_sweep` disagreed on outbox deletion (the privacy sweep's `status <> 'queued'` would delete retryable failed/sending rows), anonymisation format ('deleted-' vs 'deleted:'), purged_at marking and gift-idea redaction. `run_retention` is now the single canonical implementation (terminal-status-only outbox deletion, 'deleted:' format matching `privacy_erase_handle`, gift-idea redaction, purged_at marking); `privacy_retention_sweep` is a thin wrapper over it so the two RPC names can never diverge again.
5. **Known caveat, not fixable forward**: `20261214000000_privacy_compliance.sql` ends with `revoke ... from public, anon, authenticated`. On vanilla Postgres the `anon`/`authenticated` roles do not exist and the statement errors. On Supabase (the only target) both roles exist, so this is harmless there; verified clean apply on scratch Postgres with those roles present.
6. **Known caveat, needs orchestrator decision**: three merged migrations share the version prefix `20261213000000` (`reliability`, `trust_safety` and originally the WS-A files, which were already re-timestamped to `202612131*`). Supabase CLI uses the numeric prefix as a unique migration version, so the duplicates may break `supabase migration up`. Renaming merged files was out of scope for this audit.
7. Trigger creation verified: no duplicate trigger names across migrations; all new-table triggers reference the existing `santa_set_updated_at` function and apply cleanly.
8. Functional verification on scratch Postgres: game insert default state OPEN; opt_outs final column shape correct; suppression_list absent; a FINISHED game older than 30 days lost wishes and had players anonymised to `deleted:<uuid>` with `purged_at` set, and repeat runs are no-ops.
