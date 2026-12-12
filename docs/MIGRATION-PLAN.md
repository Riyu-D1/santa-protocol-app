# Migration plan

Migrations are files only. Devin must not apply them to production.

## State mapping

Old `OPEN` maps to `OPEN` when no assignments exist. Old `POLLING`, `LOCKED`, `DRAWN`, `INTERVIEWING`, `COLLECTING` and `READY` map to `DRAWN` only when assignments exist; otherwise they map to `OPEN` so the host can correct setup and draw explicitly. Old `REVEALED` and `CLOSED` map to `FINISHED`. New terminal `CANCELLED` has no old source. `DRAFT` rows map to `OPEN` if they have a host/player row, otherwise are cancelled during migration review.

## Forward migration order

1. Add nullable/new columns and tables first, with defaults that make old rows valid: `games.host_handle`, `games.version`, `games.finished_at`, `games.cancelled_at`, viewer token hash, purge timestamps, `players.handle_normalised`, `players.name_set_at`, job/task/outbox/opt-out/send-window tables and indexes.
2. Backfill normalised handles, host handles, versions and viewer-token hashes in bounded batches.
3. Backfill state using the mapping above.
4. Add/enable constraints for the new state enum and non-null columns only after backfill.
5. Add conditional-update/advisory-lock RPC helpers.
6. Verify row counts, orphan counts, duplicate handles and invalid states before cutover.

## Reversibility

The down migration must relax the new state constraint back to the old enum, map `FINISHED` to `CLOSED` and `DRAWN` to `DRAWN`, preserve assignments, and drop only additive constraints/indexes. Data columns and tables may be retained in a first rollback to avoid data loss; destructive drops require explicit human approval.

## Production application

A human applies the migrations with Supabase CLI or SQL in the exact file order after backing up the database, then verifies the checks in `docs/HUMAN-TODO.md`. No migration is executed by Devin against production.
