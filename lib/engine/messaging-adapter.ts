import type { Messenger } from "../messaging/messenger";
import type { MessagingProvider } from "../messaging/types";
import type { MessagingPort } from "./ports";
import type { BroadcastRequest, DirectMessageRequest } from "./types";

/**
 * Bridges WS-C's small messaging port onto WS-B's final Messenger boundary.
 * All ordinary text goes through Messenger.dm/broadcast (and therefore the
 * durable outbox). A provider group can only be created through the final
 * provider contract because Messenger intentionally exposes text sending, not
 * group provisioning; the creation message is the already-Guardian-screened
 * draw broadcast and uses the same idempotency key. WS-B should replace that
 * provisioning edge with a durable outbox job if it adds one.
 */
export function createMessengerMessagingPort(
  messenger: Messenger,
  provider?: Pick<MessagingProvider, "capabilities" | "createGroup">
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
        replyingToRecipient: true,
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
        provider?.createGroup &&
        recipients.length > 0 &&
        (maxGroupSize === 0 || recipients.length + 1 <= maxGroupSize)
      );

      if (!message.groupRef && canUseNativeGroup && provider?.createGroup) {
        try {
          const created = await provider.createGroup({
            gameId: message.gameId,
            title: `Secret Santa ${message.gameCode ?? ""}`.trim(),
            recipients: recipients.map((recipient) => recipient.handle),
            openingText: message.text,
            idempotencyKey: message.idempotencyKey
          });
          return { groupRef: created.groupRef };
        } catch {
          // Fall back to durable fan-out below when group provisioning is unavailable.
        }
      }

      await messenger.broadcast({
        gameId: message.gameId,
        groupRef: message.groupRef ?? undefined,
        recipients,
        text: message.text,
        idempotencyKey: message.idempotencyKey,
        replyingToRecipient: true,
        agent: "conductor"
      });
      return { groupRef: message.groupRef ?? null };
    }
  };
}
