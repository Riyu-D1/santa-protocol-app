import { createHmac } from "node:crypto";
import { hashViewerToken } from "../../../app/live/_lib/viewer-token";
import { createAiIntentPort, createAiWishlistStructurer, createConversationEngine, type ConversationEngineOptions } from "../../engine";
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
/**
 * Creates one private live-board URL per game while persisting only its hash.
 * The token is a 128-bit keyed pseudorandom value derived from the unique game
 * id, not a database-readable secret. Derivation is deliberate: if a worker
 * crashes after storing the hash but before the host text is flushed, a retry
 * can reconstruct the same one-time link without ever storing the raw token.
 */
export function createViewerLinkPort(appUrl = process.env.NEXT_PUBLIC_APP_URL): ViewerLinkPort {
  return {
    async create(gameId, code) {
      if (!appUrl) return null;
      const secret = process.env.VIEWER_TOKEN_SALT ?? process.env.HANDLE_HASH_SALT;
      // A public fallback would make every live-board URL reconstructable by
      // anyone who knows the open-source code and a game id. No configured
      // secret means no viewer link, never a predictable one.
      if (!secret) return null;
      const token = createHmac("sha256", secret).update(`viewer:${gameId}`).digest("hex").slice(0, 32);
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
    wishlistStructuring: options.wishlistStructuring ?? createAiWishlistStructurer() ?? undefined,
    ai: options.ai ?? createAiIntentPort() ?? undefined
  });
}

export type { ConversationEngineOptions } from "../../engine";
