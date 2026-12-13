import type { MessagingProvider } from "../messaging/provider";
import type { MessagingPort } from "./ports";
import type { BroadcastRequest, DirectMessageRequest } from "./types";

function textPart(text: string) {
  return [{ type: "text" as const, value: text }];
}

function recipientsOf(message: BroadcastRequest) {
  return (message.recipients ?? []).map((recipient) => ({
    handle: recipient.handle,
    displayName: recipient.name ?? undefined
  }));
}

/**
 * WS-B adapter: maps the engine's deliberately small messaging port onto the
 * vendor-neutral MessagingProvider interface. Native/fanout group creation is
 * owned here so provider details never enter the conversation engine; the
 * returned provider-neutral group id is persisted by the engine as groupRef.
 * Production wiring must still put WS-B's durable outbox, rate limiting and
 * retry policy in front of the provider; this class is only the protocol
 * translation boundary, not a queueing layer.
 */
export function createProviderMessagingPort(provider: MessagingProvider): MessagingPort {
  const groups = provider.capabilities.nativeGroups || provider.capabilities.fanoutGroups;
  return {
    capabilities: { groups, maxGroupSize: Number.MAX_SAFE_INTEGER },

    async sendDirect(message: DirectMessageRequest) {
      await provider.sendDirect({
        gameId: message.gameId ?? undefined,
        to: message.toHandle,
        parts: textPart(message.text),
        idempotencyKey: message.idempotencyKey
      });
    },

    async broadcast(message: BroadcastRequest) {
      const recipients = recipientsOf(message);
      if (!groups || recipients.length === 0) {
        for (const [index, recipient] of recipients.entries()) {
          await provider.sendDirect({
            gameId: message.gameId,
            to: recipient.handle,
            parts: textPart(message.text),
            idempotencyKey: `${message.idempotencyKey}:fanout:${index}`
          });
        }
        return { groupRef: message.groupRef ?? null };
      }

      const input = {
        gameId: message.gameId,
        code: message.gameCode ?? "",
        recipients,
        openingText: message.text,
        idempotencyKey: message.idempotencyKey
      };
      if (!message.groupRef) {
        const created = await provider.createGroup(input);
        return { groupRef: created.groupId };
      }

      await provider.sendGroup({
        ...input,
        groupId: message.groupRef,
        parts: textPart(message.text)
      });
      return { groupRef: message.groupRef };
    }
  };
}
