import type { GuardianPort } from "../engine/ports";
import type { BroadcastRequest, DirectMessageRequest, EngineAssignment, EngineGame, EnginePlayer } from "../engine/types";
import { checkOutbound } from "./check";
import type { GuardianContext } from "./types";

type EngineGuardianContext = {
  game: EngineGame | null;
  players: EnginePlayer[];
  assignments: EngineAssignment[];
  wishlists: Readonly<Record<string, readonly string[]>>;
};

function guardianContext(context: EngineGuardianContext): { context: GuardianContext; activePlayers: EnginePlayer[] } | null {
  if (!context.game) return null;
  const activePlayers = context.players.filter((player) => player.state === "ACTIVE");
  const assignedIds = new Set(context.assignments.flatMap((assignment) => [assignment.giverId, assignment.receiverId]));
  const guardianPlayers = context.players.filter((player) => player.state === "ACTIVE" || assignedIds.has(player.id));
  return {
    activePlayers,
    context: {
      gameId: context.game.id,
      gameState: context.game.state,
      names: Object.fromEntries(guardianPlayers.map((player) => [player.id, player.name ?? "Unnamed player"])),
      nicknames: Object.fromEntries(guardianPlayers.map((player) => [player.id, []])),
      handles: Object.fromEntries(guardianPlayers.map((player) => [player.id, player.handle])),
      assignments: context.assignments.map((assignment) => ({ giver_id: assignment.giverId, receiver_id: assignment.receiverId })),
      wishDetails: Object.fromEntries(
        guardianPlayers.map((player) => [player.id, context.wishlists[player.id] ?? []])
      )
    }
  };
}

function failClosed(reason: string) {
  return { verdict: "block" as const, text: "", reason };
}

/**
 * Adapter between the vendor-neutral conversation engine and the existing
 * deterministic Guardian. The engine passes real display names, handles,
 * assignments and wishlists; the legacy checker remains the final fail-closed
 * gate for pair disclosure and wish forwarding mistakes.
 */
export function createEngineGuardian(): GuardianPort {
  return {
    async screenDirect(message: DirectMessageRequest, context: EngineGuardianContext) {
      if (!context.game || !message.playerId) {
        return /\+?\d[\d\s().-]{5,}\d/.test(message.text)
          ? failClosed("system message contains a handle-like number")
          : { verdict: "allow" as const, text: message.text };
      }
      const prepared = guardianContext(context);
      if (!prepared) return failClosed("missing game context");
      const result = checkOutbound(
        {
          gameId: context.game.id,
          chatId: `dm:${message.toHandle}`,
          chatKind: "dm",
          recipientPlayerIds: [message.playerId],
          text: message.text,
          agent: "conductor"
        },
        prepared.context
      );
      if (result.verdict === "block") return failClosed(result.reason);
      return { verdict: result.verdict, text: result.safeText ?? message.text, reason: result.reason };
    },

    async screenBroadcast(message: BroadcastRequest, context: EngineGuardianContext & { game: EngineGame }) {
      const prepared = guardianContext(context);
      if (!prepared) return failClosed("missing game context");
      const result = checkOutbound(
        {
          gameId: context.game.id,
          chatId: `group:${context.game.id}`,
          chatKind: "group",
          recipientPlayerIds: prepared.activePlayers.map((player) => player.id),
          text: message.text,
          agent: "conductor"
        },
        prepared.context
      );
      if (result.verdict === "block") return failClosed(result.reason);
      return { verdict: result.verdict, text: result.safeText ?? message.text, reason: result.reason };
    }
  };
}
