import { webhookEvents } from "../db";
import { processWebhookPayload, type ProcessWebhookDependencies } from "./processor";
import { redactText } from "./privacy";

export interface ReaperDependencies extends ProcessWebhookDependencies {
  now?: () => Date;
  staleAfterMs?: number;
  maxAttempts?: number;
}

/**
 * Replay-safety backstop. Linq delivers webhooks at least once and processing
 * happens async, so an instance can die after claiming an event but before
 * finishing it. Anything stuck in received/failed with a stored payload is
 * re-run here. Reprocessing is safe because every downstream write keys off
 * idempotency keys or compare-and-set state transitions.
 */
export async function reprocessStaleWebhookEvents(deps: ReaperDependencies = {}): Promise<{ reprocessed: number; failed: number }> {
  const now = deps.now?.() ?? new Date();
  const staleAfterMs = deps.staleAfterMs ?? 2 * 60_000;
  const maxAttempts = deps.maxAttempts ?? 5;
  const stale = await webhookEvents.listStale(new Date(now.getTime() - staleAfterMs), maxAttempts, 20, deps.db);
  let reprocessed = 0;
  let failed = 0;

  for (const event of stale) {
    if (!event.payload_json) continue;
    try {
      await processWebhookPayload(event.payload_json, { ...deps, isReplay: true });
      await webhookEvents.markProcessed(event.event_id, deps.db);
      reprocessed += 1;
    } catch (error) {
      failed += 1;
      console.error("[reaper] webhook reprocess failed", {
        eventId: event.event_id,
        error: error instanceof Error ? redactText(error.message).slice(0, 120) : "unknown"
      });
      try {
        await webhookEvents.markFailed(event.event_id, deps.db);
      } catch {
        // never let bookkeeping failure stop the sweep
      }
    }
  }

  return { reprocessed, failed };
}
