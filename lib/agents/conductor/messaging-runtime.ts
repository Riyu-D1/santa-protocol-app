import { randomUUID } from "node:crypto";
import { createDatabaseMessengerGuardian, type MessengerGuardian } from "../../messaging/guardian";
import { createMessenger, type Messenger } from "../../messaging/messenger";
import type { MessagingStore, ScheduledTask } from "../../messaging/store";
import type { MessagingProvider } from "../../messaging/types";
import { createMessengerMessagingPort } from "../../engine/messaging-adapter";
import { createEngineInboundProcessor } from "../../engine/inbound";
import type { ConversationEngine, ConversationEngineOptions } from "../../engine";
import type { MessagingPort, SchedulerPort } from "../../engine/ports";
import { createScheduledTaskHandler, type InboundProcessor, type ScheduledTaskHandler } from "../../messaging/jobs";
import { createConductorConversationEngine } from "./conversation";

const engineTaskKinds = ["open-game-host-nudge", "unnamed-player-nudge", "auto-finish"] as const;

/** WS-B Messenger Guardian with the legally required system-scoped path restored. */
export function createSystemAwareMessengerGuardian(guardian: MessengerGuardian = createDatabaseMessengerGuardian()): MessengerGuardian {
  return async (input) => {
    // HELP/STOP/DELETE ME replies have no game row by design; WS-A therefore made
    // outbox.game_id nullable. The engine Guardian already screens these texts;
    // the database Guardian cannot load game context for them and must not turn
    // a required compliance reply into a missing-game block.
    if (!input.gameId) return { verdict: "allow", text: input.text };
    return guardian(input);
  };
}

/** Scheduler port backed by WS-B's durable scheduled_tasks table. */
export function createMessagingSchedulerPort(store: MessagingStore): SchedulerPort {
  return {
    async schedule(task) {
      const now = new Date().toISOString();
      await store.insertScheduledTask({
        id: randomUUID(),
        gameId: task.gameId,
        kind: task.kind,
        runAt: task.runAt,
        status: "queued",
        dedupeKey: task.dedupeKey,
        payload: task.playerId ? { playerId: task.playerId } : {},
        attempts: 0,
        createdAt: now,
        updatedAt: now
      });
    }
  };
}

/** Task-kind registrations for WS-B's `createScheduledTaskHandler`. */
export function createConversationScheduledTaskHandlers(engine: ConversationEngine) {
  return Object.fromEntries(engineTaskKinds.map((kind) => [kind, async (task: ScheduledTask) => {
    if (!task.gameId) throw new Error(`engine task ${kind} is missing gameId`);
    await engine.handleScheduledTask({
      gameId: task.gameId,
      kind,
      runAt: task.runAt,
      dedupeKey: task.dedupeKey,
      playerId: typeof task.payload.playerId === "string" ? task.payload.playerId : undefined
    });
  }]));
}


/** Workshop beats are presentation-only; dynamic import keeps them optional and never blocks game flow. */
function createDatabaseWorkshopEvents() {
  return {
    async record(input: Parameters<NonNullable<ConversationEngineOptions["workshopEvents"]>["record"]>[0]) {
      const workshop = await import("../../workshop/record").catch(() => null);
      await workshop?.recordWorkshopEvent(input).catch(() => undefined);
    }
  };
}

let cachedEngine: { providerName: string; engine: ConversationEngine } | undefined;

/**
 * Process-wide production engine assembly. The state lives in Postgres; the
 * singleton exists so the engine's per-process fairness queue is at least
 * consistent within one serverless instance.
 */
export function getConductorConversationEngine(provider: MessagingProvider, store: MessagingStore): ConversationEngine {
  if (!cachedEngine || cachedEngine.providerName !== provider.name) {
    const ports = createConductorMessagingPorts(provider, store);
    cachedEngine = {
      providerName: provider.name,
      engine: createConductorConversationEngine({
        messaging: ports.messaging,
        scheduler: ports.scheduler,
        senderNumber: process.env.NEXT_PUBLIC_JOIN_NUMBER ?? "this number",
        workshopEvents: createDatabaseWorkshopEvents()
      })
    };
  }
  return cachedEngine.engine;
}

/** Ready-made registrations for both fast-ack webhook continuation and the cron runner. */
export function createConductorJobIntegration(
  provider: MessagingProvider,
  store: MessagingStore,
  extraTaskHandlers: Record<string, ScheduledTaskHandler> = {}
): { processInbound: InboundProcessor; handleScheduledTask: ScheduledTaskHandler; engine: ConversationEngine } {
  const engine = getConductorConversationEngine(provider, store);
  return {
    engine,
    processInbound: createEngineInboundProcessor(engine),
    handleScheduledTask: createScheduledTaskHandler({
      ...createConversationScheduledTaskHandlers(engine),
      ...extraTaskHandlers
    })
  };
}

/** Test hook: serverless instances never share this cache in production. */
export function resetConductorConversationEngineForTests(): void {
  cachedEngine = undefined;
}

export interface ConductorMessagingPorts {
  messenger: Messenger;
  messaging: MessagingPort;
  scheduler: SchedulerPort;
}

/**
 * Production WS-B boundary for the engine: texts enter the durable Messenger
 * outbox, nudges enter durable scheduled tasks, and game-scoped sends retain
 * WS-B's fail-closed database Guardian.
 */
export function createConductorMessagingPorts(provider: MessagingProvider, store: MessagingStore): ConductorMessagingPorts {
  const messenger = createMessenger(provider, store, { guardian: createSystemAwareMessengerGuardian() });
  return {
    messenger,
    messaging: createMessengerMessagingPort(messenger, provider),
    scheduler: createMessagingSchedulerPort(store)
  };
}
