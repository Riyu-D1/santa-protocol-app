import type { Messenger } from "../messaging/messenger";
import type { MessagingProvider } from "../messaging/types";
import type { MessagingPort } from "./ports";
import type { BroadcastRequest, DirectMessageRequest } from "./types";

/**
 * Bridges WS-C's small messaging port onto WS-B's final Messenger boundary.
 * All ordinary text and first-time native group provisioning go through the
 * durable outbox. If native group creation dead-letters, WS-B falls back to
 * durable direct fan-out, so the conversation engine never depends on a
 * provider-specific group feature for correctness.
 */
export function createMessengerMessagingPort(
  messenger: Messenger,
  provider?: Pick<MessagingProvider, "capabilities">
): MessagingPort {
  const groupCapabilities = provider?.capabilities;
  return {
    capabilities: {
      groups: groupCapabilities?.groups ?? false,
      maxGroupSize: groupCapabilities?.maxGroupSize ?? 0
    },

    async sendDirect(message: DirectMessageRequest) {
      await messenger.dm({
        gameId: message.gameId ?? undefined,
        to: message.toChatRef ?? message.toHandle,
        recipientHandle: message.toHandle,
        recipientPlayerId: message.playerId ?? undefined,
        text: message.text,
        idempotencyKey: message.idempotencyKey,
        replyingToRecipient: message.replyingToRecipient ?? true,
        system: message.system,
        agent: "conductor"
      });
    },

    async broadcast(message: BroadcastRequest) {
      const recipients = (message.recipients ?? []).map((recipient) => ({
        handle: recipient.handle,
        playerId: recipient.playerId
      }));
      const maxGroupSize = groupCapabilities?.maxGroupSize ?? 0;
      const canUseNativeGroup = Boolean(
        groupCapabilities?.groups &&
        recipients.length > 0 &&
        (maxGroupSize === 0 || recipients.length + 1 <= maxGroupSize)
      );

      if (!message.groupRef && message.allowGroupCreate === true && canUseNativeGroup) {
        const queued = await messenger.createGroup({
          gameId: message.gameId,
          title: `Secret Santa ${message.gameCode ?? ""}`.trim(),
          recipients,
          openingText: message.text,
          idempotencyKey: message.idempotencyKey,
          agent: "conductor"
        });
        if (queued !== "blocked") return { groupRef: null };
      }

      await messenger.broadcast({
        gameId: message.gameId,
        groupRef: message.groupRef ?? undefined,
        recipients,
        text: message.text,
        idempotencyKey: message.idempotencyKey,
        replyingToRecipient: message.replyingToRecipient ?? false,
        agent: "conductor"
      });
      return { groupRef: message.groupRef ?? null };
    }
  };
}
