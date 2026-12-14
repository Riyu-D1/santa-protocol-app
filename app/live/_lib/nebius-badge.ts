export interface BadgeReading {
  model: string;
  latencyMs: number | null;
  tokensPerSec: number | null;
  at: string;
  mock: boolean;
}

export interface BadgeReply {
  id: string;
  at: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function stringField(row: Record<string, unknown>, key: string): string | null {
  const value = row[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numberField(row: Record<string, unknown>, ...keys: string[]): number | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
}

function rowsFromPayload(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.map(asRecord).filter((row): row is Record<string, unknown> => row !== null);
  }
  const record = asRecord(payload);
  if (!record) return [];
  for (const key of ["telemetry", "readings", "items"]) {
    if (Array.isArray(record[key])) return rowsFromPayload(record[key]);
  }
  return stringField(record, "model") ? [record] : [];
}

export function readingFromTelemetry(payload: unknown): BadgeReading | null {
  const row = rowsFromPayload(payload)[0];
  if (!row) return null;
  const model = stringField(row, "model");
  if (!model || model.toUpperCase() === "MOCK") return null;
  const latencyMs = numberField(row, "latencyMs", "latency_ms");
  let tokensPerSec = numberField(row, "tokensPerSec", "tokens_per_sec");
  const completionTokens = numberField(row, "completionTokens", "completion_tokens");
  if (tokensPerSec === null && completionTokens !== null && latencyMs !== null && latencyMs > 0) {
    tokensPerSec = Number(((completionTokens / latencyMs) * 1000).toFixed(1));
  }
  return {
    model,
    latencyMs,
    tokensPerSec,
    at: stringField(row, "at") ?? "",
    mock: false
  };
}

export function mockFeedFromReplies(replies: BadgeReply[]): BadgeReading[] {
  return replies.map((reply) => ({
    model: "MOCK",
    latencyMs: null,
    tokensPerSec: null,
    at: reply.at,
    mock: true
  }));
}

export function formatBadgeReading(reading: BadgeReading): string {
  // No reading yet: say so instead of showing decorative dashes.
  if (reading.latencyMs === null && reading.tokensPerSec === null) return `${reading.model} · no data yet`;
  const latency = reading.latencyMs === null ? "no data yet" : `${reading.latencyMs} ms`;
  const rate = reading.tokensPerSec === null ? "" : ` | ${reading.tokensPerSec} tok/s`;
  return `${reading.model} | ${latency}${rate}`;
}
