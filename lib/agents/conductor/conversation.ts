import { hashViewerToken, mintViewerToken } from "../../../app/live/_lib/viewer-token";
import { createAiIntentPort, createConversationEngine, type ConversationEngineOptions } from "../../engine";
import { createPostgresConversationStore } from "../../engine/postgres-store";
import type { ViewerLinkPort } from "../../engine/ports";
import { createAiGiftIdeaProvider, createEngineGiftScout } from "../giftscout/engine";
import { createEngineGuardian } from "../../guardian/engine";
import { createAiMediaUnderstanding } from "../../engine/media";

/**
 * Production assembly point for the final-spec conversation layer.
 *
 * The store and messaging objects are deliberately the narrow WS-C ports rather
 * than concrete WS-A/WS-B modules. Their owning workstreams can therefore adapt
 * Postgres/outbox semantics without the engine importing provider or database
 * implementation details.
 */
/** Mints one private live-board URL per game while persisting only its hash. */
export function createViewerLinkPort(appUrl = process.env.NEXT_PUBLIC_APP_URL): ViewerLinkPort {
  return {
    async create(_gameId, code) {
      if (!appUrl) return null;
      const token = mintViewerToken();
      return {
        url: `${appUrl.replace(/\/$/, "")}/live/${code}?k=${token}`,
        tokenHash: hashViewerToken(token)
      };
    }
  };
}

export function createConductorConversationEngine(options: ConversationEngineOptions) {
  return createConversationEngine({
    ...options,
    // Production correctness must never depend on process memory. Tests can
    // still inject InMemoryConversationStore explicitly through options.
    store: options.store ?? createPostgresConversationStore(),
    guardian: options.guardian ?? createEngineGuardian(),
    giftScout: options.giftScout ?? createEngineGiftScout({ generateIdeas: createAiGiftIdeaProvider() ?? undefined }),
    viewerLinks: options.viewerLinks ?? createViewerLinkPort(),
    mediaUnderstanding: options.mediaUnderstanding ?? createAiMediaUnderstanding() ?? undefined,
    ai: options.ai ?? createAiIntentPort() ?? undefined
  });
}

export type { ConversationEngineOptions } from "../../engine";
