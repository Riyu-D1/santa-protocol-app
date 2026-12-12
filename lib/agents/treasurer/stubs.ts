import { NotImplementedError, type InternalEvent, type OutboundIntent, type OutboundSendResult } from "../../types";

const delivered = new Map<string, OutboundSendResult>();

export function resetOutboundStub(): void {
  delivered.clear();
}

export function outboundStubResult(idempotencyKey: string): OutboundSendResult | undefined {
  return delivered.get(idempotencyKey);
}

/** Calls W1 outbound.send(). Until that exists, queues one result per idempotency key. */
export async function sendThroughOutbound(intent: OutboundIntent): Promise<OutboundSendResult> {
  const prior = delivered.get(intent.idempotencyKey);
  if (prior) return prior;

  try {
    const outbound = await import("../../linq/outbound");
    const result = await outbound.send(intent);
    delivered.set(intent.idempotencyKey, result);
    return result;
  } catch (error) {
    if (!(error instanceof NotImplementedError)) throw error;
  }

  const result: OutboundSendResult = {
    status: "queued",
    messageId: `STUB:${intent.idempotencyKey}`
  };
  delivered.set(intent.idempotencyKey, result);
  console.info("STUB treasurer outbound.send is not implemented; queued locally", {
    gameId: intent.gameId,
    idempotencyKey: intent.idempotencyKey,
    label: "STUB"
  });
  return result;
}

export async function notifyConductorStub(event: InternalEvent): Promise<void> {
  try {
    const conductor = await import("../conductor");
    await conductor.handleEvent(event);
  } catch (error) {
    if (!(error instanceof NotImplementedError)) throw error;
    console.info("STUB treasurer: Conductor.handleEvent is not implemented", {
      type: event.type,
      game_id: event.game_id,
      label: "STUB"
    });
  }
}
