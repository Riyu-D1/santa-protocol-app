import type { EnginePort, IntakePort, OutboxPort, ProviderPort } from "./ports";
import { FakeProvider } from "./fake-provider";
import { ReferenceEngine, ReferenceIntake } from "./reference-engine";
import { ReferenceOutbox } from "./reference-outbox";

/**
 * THE single rewiring point for the whole quality harness.
 *
 * Every regression, concurrency, property and rehearsal test constructs its
 * world through this module. While WS-A/WS-B/WS-C are in flight the ports are
 * satisfied by the in-memory reference implementations. When the real
 * modules land, replace the factories below with adapters over:
 *
 *   createEngine   -> lib/engine (WS-C) constructed over lib/messaging/fake
 *                     (WS-B) and the in-memory FakeDatabaseClient (WS-A)
 *   createIntake   -> the real webhook processing pipeline behind the fake
 *                     provider's verifyWebhook() output
 *   createOutbox   -> lib/messaging/outbox.ts over FakeDatabaseClient
 *
 * The test bodies must NOT change. Rewiring steps are documented in
 * docs/QUALITY.md.
 */
export interface HarnessWorld {
  provider: ProviderPort;
  engine: EnginePort;
  intake: IntakePort;
  outbox: OutboxPort;
}

/** Deterministic seeded PRNG (mulberry32) for reproducible worlds. */
export function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function createWorld(
  options: { providerLatencyMs?: number; seed?: number } = {}
): HarnessWorld {
  const provider = new FakeProvider(options.providerLatencyMs ?? 0);
  const engine = new ReferenceEngine(provider, {
    random: options.seed === undefined ? undefined : seededRng(options.seed)
  });
  const intake = new ReferenceIntake(engine);
  const outbox = new ReferenceOutbox(provider);
  return { provider, engine, intake, outbox };
}

let eventCounter = 0;

/** Build a normalised inbound event with unique ids. */
export function inboundEvent(from: string, text: string): {
  eventId: string;
  messageId: string;
  from: string;
  text: string;
  kind: "dm";
} {
  eventCounter += 1;
  return {
    eventId: `evt-${eventCounter}`,
    messageId: `msg-${eventCounter}`,
    from,
    text,
    kind: "dm"
  };
}

/** Convenience: deliver one text into the world through the intake path. */
export async function textIn(world: HarnessWorld, from: string, text: string): Promise<void> {
  await world.intake.accept(inboundEvent(from, text));
}
