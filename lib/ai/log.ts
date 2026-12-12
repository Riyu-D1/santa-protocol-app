import type { AiOperation } from "./errors";
import { maskSummary } from "./mask";

export type { AiOperation };

export interface AiLogEntry {
  op: AiOperation;
  model: string;
  latencyMs: number;
  summary: string;
  error?: string;
  provider?: "nebius" | "openai-fallback";
  tokensPerSec?: number;
}

export type AiLogger = (entry: AiLogEntry) => void;

export function elapsedMs(started: number): number {
  return Math.max(0, Math.round(performance.now() - started));
}

export function defaultAiLogger(entry: AiLogEntry): void {
  const provider = entry.provider ? ` provider=${entry.provider}` : "";
  const latencyKey = entry.op === "reply" ? "latencyMs" : "latency_ms";
  const rate = typeof entry.tokensPerSec === "number" ? ` tok/s=${entry.tokensPerSec}` : "";
  const error = entry.error ? ` error=${JSON.stringify(entry.error)}` : "";
  console.info(
    `lib/ai op=${entry.op}${provider} model=${entry.model} ${latencyKey}=${entry.latencyMs}${rate} summary=${JSON.stringify(entry.summary)}${error}`
  );
}

export function writeAiLog(logger: AiLogger, entry: AiLogEntry, secrets: readonly string[] = []): void {
  logger({
    op: entry.op,
    model: maskSummary(entry.model, secrets),
    latencyMs: entry.latencyMs,
    summary: maskSummary(entry.summary, secrets),
    error: entry.error ? maskSummary(entry.error, secrets) : undefined,
    provider: entry.provider,
    tokensPerSec: entry.tokensPerSec
  });
}
