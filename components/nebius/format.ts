export interface NebiusBadgeTelemetry {
  provider?: string;
  model?: string;
  latencyMs?: number;
  latency_ms?: number;
  tokensPerSec?: number | null;
  tokens_per_sec?: number | null;
}

function latencyOf(telemetry: NebiusBadgeTelemetry): number | null {
  if (typeof telemetry.latencyMs === "number" && Number.isFinite(telemetry.latencyMs)) return telemetry.latencyMs;
  if (typeof telemetry.latency_ms === "number" && Number.isFinite(telemetry.latency_ms)) return telemetry.latency_ms;
  return null;
}

function rateOf(telemetry: NebiusBadgeTelemetry): number | null {
  if (typeof telemetry.tokensPerSec === "number" && Number.isFinite(telemetry.tokensPerSec)) return telemetry.tokensPerSec;
  if (typeof telemetry.tokens_per_sec === "number" && Number.isFinite(telemetry.tokens_per_sec)) {
    return telemetry.tokens_per_sec;
  }
  return null;
}

/** `model-id | latency ms | tok/s` from a real completion. Returns null when the numbers are missing. */
export function formatNebiusBadgeText(telemetry: NebiusBadgeTelemetry | null | undefined): string | null {
  const model = telemetry?.model?.trim();
  const latencyMs = telemetry ? latencyOf(telemetry) : null;
  if (!model || latencyMs === null) return null;
  const rate = telemetry ? rateOf(telemetry) : null;
  const latency = `${Math.max(0, Math.round(latencyMs))} ms`;
  if (rate === null) return `${model} | ${latency}`;
  return `${model} | ${latency} | ${rate} tok/s`;
}
