import { webhookEvents } from "../db";
import type { ConductorAiTelemetry } from "../agents/conductor/ai-reply";
import { processNormalizedInboundEvent, type ProcessWebhookDependencies } from "../linq/processor";
import { redactText } from "../linq/privacy";
import { getMessagingProvider } from "./index";
import type { MessagingProvider, MessagingWebhookInput } from "./provider";

export interface MessagingWebhookDependencies extends ProcessWebhookDependencies {
  provider?: MessagingProvider;
  claim?: typeof webhookEvents.claim;
  markProcessed?: typeof webhookEvents.markProcessed;
  markFailed?: typeof webhookEvents.markFailed;
  processInline?: boolean | ((eventType: string) => boolean);
  schedule?: (task: () => Promise<void>) => void;
}

export interface MessagingWebhookResult {
  status: number;
  body: Record<string, unknown>;
}

function errorForLog(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${redactText(error.message)}`;
  return "unknown";
}

function messageIdForDedupe(event: Awaited<ReturnType<MessagingProvider["parseInbound"]>>): string | null {
  return event.kind === "message" ? event.messageId || null : null;
}

export async function handleMessagingWebhook(
  input: MessagingWebhookInput,
  deps: MessagingWebhookDependencies = {}
): Promise<MessagingWebhookResult> {
  const provider = deps.provider ?? getMessagingProvider();
  const verification = await provider.verifyWebhook(input);
  if (!verification.ok) {
    const status = verification.reason === "webhook_not_configured" ? 500 : 401;
    return { status, body: { ok: false, error: verification.reason } };
  }

  const event = await provider.parseInbound(input);
  const claim = deps.claim ?? webhookEvents.claim;
  const claimed = await claim(
    {
      eventId: verification.eventId,
      messageId: messageIdForDedupe(event),
      type: event.eventType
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
      const processed = await processNormalizedInboundEvent(event, deps);
      aiTelemetry = processed.ai;
      await markProcessed(verification.eventId, deps.db);
    } catch (error) {
      console.error("[messaging] webhook processing failed", {
        provider: provider.name,
        eventId: verification.eventId,
        eventType: event.eventType,
        messageId: messageIdForDedupe(event),
        error: errorForLog(error)
      });
      try {
        await markFailed(verification.eventId, deps.db);
      } catch (markError) {
        console.error("[messaging] webhook markFailed failed", {
          provider: provider.name,
          eventId: verification.eventId,
          error: errorForLog(markError)
        });
      }
    }
  };

  const processInline = typeof deps.processInline === "function" ? deps.processInline(event.eventType) : deps.processInline === true;
  if (processInline) await runProcessing();
  else if (deps.schedule) deps.schedule(runProcessing);
  else await runProcessing();

  const latestAi = aiTelemetry.at(-1);
  return {
    status: 200,
    body: {
      ok: true,
      duplicate: false,
      provider: provider.name,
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
