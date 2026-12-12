import { createAiIntentPort, createConversationEngine, type ConversationEngineOptions } from "../../engine";
import { createEngineGiftScout } from "../giftscout/engine";
import { createEngineGuardian } from "../../guardian/engine";

/**
 * Production assembly point for the final-spec conversation layer.
 *
 * The store and messaging objects are deliberately the narrow WS-C ports rather
 * than concrete WS-A/WS-B modules. Their owning workstreams can therefore adapt
 * Postgres/outbox semantics without the engine importing provider or database
 * implementation details.
 */
export function createConductorConversationEngine(options: ConversationEngineOptions) {
  return createConversationEngine({
    ...options,
    guardian: options.guardian ?? createEngineGuardian(),
    giftScout: options.giftScout ?? createEngineGiftScout(),
    ai: options.ai ?? createAiIntentPort() ?? undefined
  });
}

export type { ConversationEngineOptions } from "../../engine";
