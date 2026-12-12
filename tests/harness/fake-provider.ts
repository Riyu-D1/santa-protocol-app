import type { ProviderPort, SentMessage } from "./ports";

/**
 * In-memory fake messaging provider. Records every accepted send so tests
 * and the rehearsal can assert exact outbound traffic. Never touches network.
 */
export class FakeProvider implements ProviderPort {
  sent: SentMessage[] = [];
  /** Artificial latency so parallel tests actually interleave. */
  constructor(private readonly latencyMs = 0) {}

  async sendText(to: string, text: string, idempotencyKey: string): Promise<void> {
    if (this.latencyMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.latencyMs));
    }
    this.sent.push({ to, text, idempotencyKey });
  }

  reset(): void {
    this.sent = [];
  }
}
