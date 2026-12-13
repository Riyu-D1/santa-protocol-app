import { createPrivacyRpc, type PrivacyRpc } from "./rpc";

/**
 * Retention sweep (final spec 2.7). The heavy lifting is the
 * `privacy_retention_sweep` SQL function installed by the privacy migration,
 * which atomically:
 *  - deletes webhook_events/inbound_jobs rows older than 30 days and terminal sent/dead outbox rows older than 30 days
 *  - for games in a terminal state (FINISHED/CANCELLED, plus legacy
 *    CLOSED/REVEALED) for more than 30 days: deletes wishes, messages,
 *    assignments, guardian_events, agent_runs and blanks player
 *    handles/names, keeping the rows so aggregate counts survive.
 *
 * The production `/api/jobs/run` route ensures one daily `retention.sweep`
 * scheduled_tasks row and the registered handler invokes this function.
 */
export async function runRetentionSweep(deps: { rpc?: PrivacyRpc } = {}): Promise<unknown> {
  const rpc = deps.rpc ?? createPrivacyRpc();
  return rpc.rpc("privacy_retention_sweep", {});
}
