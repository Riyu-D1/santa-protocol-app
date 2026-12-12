export type ReplyProvider = "nebius" | "openai-fallback";

export interface Telemetry {
  provider: ReplyProvider;
  model: string;
  latencyMs: number;
  tokensPerSec: number;
  promptTokens: number;
  completionTokens: number;
  at: string;
}

const history: Telemetry[] = [];
const MAX_HISTORY = 50;

export function recordTelemetry(entry: Telemetry): void {
  history.unshift(entry);
  if (history.length > MAX_HISTORY) history.length = MAX_HISTORY;
}

export function lastTelemetry(n: number): Telemetry[] {
  if (!Number.isFinite(n) || n <= 0) return [];
  const count = Math.min(Math.floor(n), history.length, MAX_HISTORY);
  return history.slice(0, count);
}

export function clearTelemetry(): void {
  history.length = 0;
}
