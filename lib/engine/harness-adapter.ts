import { randomUUID } from "node:crypto";
import { randomGameCode } from "../game/codes";
import { createEngineGiftScout } from "../agents/giftscout/engine";
import { createEngineGuardian } from "../guardian/engine";
import { createConversationEngine, type ConversationEngine } from "./engine";
import { InMemoryConversationStore } from "./memory-store";
import type { IdPort, MessagingPort } from "./ports";
import type { EngineGame, EngineGameState, EngineInboundMessage } from "./types";

export interface HarnessTextSender {
  sendText(to: string, text: string, idempotencyKey: string): Promise<void>;
}

export interface HarnessInboundEvent {
  eventId: string;
  messageId: string;
  from: string;
  text: string;
  kind: "dm" | "group";
}

export interface HarnessGameSnapshot {
  code: string;
  state: EngineGameState;
  hostHandle: string;
  players: Array<{ handle: string; name: string | null; state: "active" | "left" }>;
  assignments: Array<{ giver: string; receiver: string }>;
  budgetAmount: number | null;
  budgetCurrency: string | null;
}

class HarnessIds implements IdPort {
  id(): string {
    return randomUUID();
  }

  gameCode(): string {
    return randomGameCode();
  }
}

function harnessMessaging(sender: HarnessTextSender): MessagingPort {
  return {
    capabilities: { groups: false, maxGroupSize: 0 },
    async sendDirect(message) {
      await sender.sendText(message.toHandle, message.text, message.idempotencyKey);
    },
    async broadcast(message) {
      for (const recipient of message.recipients ?? []) {
        await sender.sendText(recipient.handle, message.text, `${message.idempotencyKey}:${recipient.playerId}`);
      }
    }
  };
}

/**
 * Structural adapter for the quality harness port documented in
 * tests/harness/ports.ts. It lives in WS-C territory so WS-E can rewire its
 * single binding without the production engine importing test code.
 *
 * The adapter intentionally uses InMemoryConversationStore: harness tests are
 * process-local, while production wiring is expected to supply the Postgres
 * implementation of the same ConversationStore port.
 */
export class ConversationEngineHarnessAdapter {
  readonly store: InMemoryConversationStore;
  readonly engine: ConversationEngine;

  constructor(sender: HarnessTextSender) {
    this.store = new InMemoryConversationStore();
    this.engine = createConversationEngine({
      store: this.store,
      messaging: harnessMessaging(sender),
      guardian: createEngineGuardian(),
      giftScout: createEngineGiftScout(),
      ids: new HarnessIds()
    });
  }

  async handleInbound(event: HarnessInboundEvent): Promise<void> {
    const input: EngineInboundMessage = {
      handle: event.from,
      text: event.text,
      providerMessageId: event.messageId
    };
    await this.engine.handleInbound(input);
  }

  private snapshot(game: EngineGame): HarnessGameSnapshot {
    const players = [...this.store.players.values()].filter((player) => player.gameId === game.id);
    const handleById = new Map(players.map((player) => [player.id, player.handle]));
    return {
      code: game.code,
      state: game.state,
      hostHandle: game.hostHandle,
      players: players.map((player) => ({
        handle: player.handle,
        name: player.name,
        state: player.state === "ACTIVE" ? "active" : "left"
      })),
      assignments: (this.store.assignments.get(game.id) ?? []).map((assignment) => ({
        giver: handleById.get(assignment.giverId) ?? assignment.giverId,
        receiver: handleById.get(assignment.receiverId) ?? assignment.receiverId
      })),
      budgetAmount: game.budgetMinor === null ? null : game.budgetMinor / 100,
      budgetCurrency: game.budgetMinor === null ? null : game.currency.toUpperCase()
    };
  }

  gameByCode(code: string): HarnessGameSnapshot | undefined {
    const game = [...this.store.games.values()].find((entry) => entry.code === code.trim().toUpperCase());
    return game ? this.snapshot(game) : undefined;
  }

  gamesHostedBy(handle: string): HarnessGameSnapshot[] {
    return [...this.store.games.values()].filter((game) => game.hostHandle === handle).map((game) => this.snapshot(game));
  }

  gamesForHandle(handle: string): HarnessGameSnapshot[] {
    const gameIds = new Set(
      [...this.store.players.values()]
        .filter((player) => player.handle === handle && player.state === "ACTIVE")
        .map((player) => player.gameId)
    );
    return [...this.store.games.values()].filter((game) => gameIds.has(game.id)).map((game) => this.snapshot(game));
  }

  allGames(): HarnessGameSnapshot[] {
    return [...this.store.games.values()].map((game) => this.snapshot(game));
  }

  isOptedOut(handle: string): boolean {
    return this.store.optOuts.has(handle);
  }
}
