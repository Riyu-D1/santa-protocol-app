import { webhookEvents } from "../db";
import { inboundMessageIdForDedupe } from "./normalise";
import { processWebhookPayload, type ProcessWebhookDependencies } from "./processor";
import type { ConductorAiTelemetry } from "../agents/conductor/ai-reply";
import { redactText } from "./privacy";
import { verifyLinqWebhookSignature } from "./signature";

export interface LinqWebhookDependencies extends ProcessWebhookDependencies {
  secret?: string;
  now?: () => Date;
  claim?: typeof webhookEvents.claim;
  markProcessed?: typeof webhookEvents.markProcessed;
  markFailed?: typeof webhookEvents.markFailed;
  processInline?: boolean | ((payload: unknown) => boolean);
  schedule?: (task: () => Promise<void>) => void;
}

export interface LinqWebhookResult {
  status: number;
  body: Record<string, unknown>;
}

function errorForLog(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${redactText(error.message)}`;
  return "unknown";
}

function parsePayload(rawBody: string): unknown | null {
  try {
    return JSON.parse(rawBody) as unknown;
  } catch {
    return null;
  }
}

export async function handleLinqWebhook(
  rawBody: string,
  headers: Pick<Headers, "get">,
  deps: LinqWebhookDependencies = {}
): Promise<LinqWebhookResult> {
  const secret = deps.secret ?? process.env.LINQ_WEBHOOK_SECRET;
  if (!secret) return { status: 500, body: { ok: false, error: "webhook_not_configured" } };

  const now = deps.now?.() ?? new Date();
  const verification = verifyLinqWebhookSignature(rawBody, headers, secret, now);
  if (!verification.ok) return { status: 401, body: { ok: false, error: verification.reason } };

  const payload = parsePayload(rawBody);
  if (!payload || typeof payload !== "object") return { status: 400, body: { ok: false, error: "invalid_json" } };
  const eventType = typeof (payload as { event_type?: unknown }).event_type === "string"
    ? ((payload as { event_type: string }).event_type)
    : "unknown";

  const claim = deps.claim ?? webhookEvents.claim;
  const claimed = await claim(
    {
      eventId: verification.eventId,
      messageId: inboundMessageIdForDedupe(payload),
      type: eventType,
      payload: payload as Record<string, unknown>
    },
    deps.db
  );

  if (claimed.outcome === "duplicate") {
    return { status: 200, body: { ok: true, duplicate: true } };
  }

  const markProcessed = deps.markProcessed ?? webhookEvents.markProcessed;
  const markFailed = deps.markFailed ?? webhookEvents.markFailed;
  let aiTelemetry: ConductorAiTelemetry[] = [];
  const runProcessing = async () => {
    try {
      const processed = await processWebhookPayload(payload, deps);
      aiTelemetry = processed.ai;
      if (aiTelemetry.length > 0) {
        console.info(
          "[w1] linq webhook ai",
          aiTelemetry.map(({ provider, model, latencyMs, tokensPerSec }) => ({ provider, model, latencyMs, tokensPerSec }))
        );
      }
      await markProcessed(verification.eventId, deps.db);
    } catch (error) {
      console.error("[w1] linq webhook processing failed", {
        eventId: verification.eventId,
        eventType,
        messageId: inboundMessageIdForDedupe(payload),
        error: errorForLog(error)
      });
      try {
        await markFailed(verification.eventId, deps.db);
      } catch (markError) {
        console.error("[w1] linq webhook markFailed failed", {
          eventId: verification.eventId,
          error: errorForLog(markError)
        });
      }
    }
  };

  const processInline = typeof deps.processInline === "function" ? deps.processInline(payload) : deps.processInline === true;
  if (processInline) await runProcessing();
  else if (deps.schedule) deps.schedule(runProcessing);
  else await runProcessing();

  const latestAi = aiTelemetry.at(-1);
  return {
    status: 200,
    body: {
      ok: true,
      duplicate: false,
      ...(latestAi
        ? {
            ai: {
              provider: latestAi.provider,
              model: latestAi.model,
              latencyMs: latestAi.latencyMs,
              tokensPerSec: latestAi.tokensPerSec
            }
          }
        : {})
    }
  };
}
