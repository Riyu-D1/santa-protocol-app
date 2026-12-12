import type { OutboundIntent } from "../../types";

/**
 * LABEL: stand-in for W1 `outbound.send()` until `lib/linq/outbound` is live.
 * Records intents and returns them. Does not call Linq.
 * Callers should pass the returned intents to `outbound.send()` once, and then drop this stub.
 */
const delivered: OutboundIntent[] = [];

export async function deliver(intents: OutboundIntent[]): Promise<OutboundIntent[]> {
  delivered.push(...intents);
  return intents;
}

export function recordedIntents(): readonly OutboundIntent[] {
  return delivered;
}

export function resetRecordedIntents(): void {
  delivered.length = 0;
}
