import type { OutboxPort, OutboxRow, ProviderPort } from "./ports";

/**
 * Reference outbox implementing the final-spec semantics:
 * - idempotency-key dedupe at enqueue time,
 * - atomic claim (synchronous status flip before the first await — the
 *   in-memory analogue of `UPDATE ... WHERE status='queued' RETURNING *`),
 * - retry with backoff, max 8 attempts,
 * - concurrent flushers never send the same key twice.
 */
export class ReferenceOutbox implements OutboxPort {
  private store = new Map<string, OutboxRow>();
  private nextId = 1;

  constructor(private readonly provider: ProviderPort) {}

  enqueue(to: string, text: string, idempotencyKey: string): void {
    if (this.store.has(idempotencyKey)) return;
    this.store.set(idempotencyKey, {
      id: this.nextId++,
      to,
      text,
      idempotencyKey,
      status: "queued",
      attempts: 0
    });
  }

  /** Atomic claim: synchronous. Returns undefined when another flusher won. */
  private claim(key: string): OutboxRow | undefined {
    const row = this.store.get(key);
    if (!row || row.status !== "queued") return undefined;
    row.status = "sending";
    return row;
  }

  async flush(): Promise<void> {
    const keys = [...this.store.keys()];
    for (const key of keys) {
      const row = this.claim(key);
      if (!row) continue;
      try {
        await this.provider.sendText(row.to, row.text, row.idempotencyKey);
        row.status = "sent";
      } catch {
        row.attempts += 1;
        row.status = row.attempts >= 8 ? "failed" : "queued";
      }
    }
  }

  rows(): OutboxRow[] {
    return [...this.store.values()].map((row) => ({ ...row }));
  }
}
