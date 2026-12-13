-- Rollback is intentionally conservative: restoring the exact previous function
-- bodies requires reapplying 20261215000000_migration_audit_fixes.sql and
-- 20261215103200_privacy_erase_handle_normalised.sql in a controlled downtime
-- window. This migration does not create data whose shape must be reversed.
select 'manual rollback: reapply prior retention/erasure definitions' as notice;
