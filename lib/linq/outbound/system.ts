import type { LinqClient } from "../client";
import { getMessagingProvider, type MessagingProvider } from "../../messaging";

export interface SystemTextMessage {
  chatId: string;
  text: string;
  idempotencyKey: string;
}

export interface SystemTextDependencies {
  linq?: Pick<LinqClient, "sendMessage">;
  messaging?: Pick<MessagingProvider, "sendDirect">;
}

function containsLink(text: string): boolean {
  return /(?:https?:\/\/|www\.|\b[a-z0-9-]+\.[a-z]{2,}(?:\/\S*)?)/i.test(text);
}

export async function sendSystemText(
  input: SystemTextMessage,
  deps: SystemTextDependencies = {}
): Promise<{ messageId: string }> {
  const text = input.text.trim();
  if (!input.chatId.trim()) throw new Error("System text requires a chat id");
  if (!text) throw new Error("System text cannot be empty");
  if (containsLink(text)) throw new Error("System text cannot contain links");
  if (!input.idempotencyKey.trim()) throw new Error("System text requires an idempotency key");

  const messaging = deps.messaging ?? (deps.linq
    ? {
        sendDirect: (messageInput: Parameters<MessagingProvider["sendDirect"]>[0]) =>
          deps.linq!.sendMessage(messageInput.chatId ?? "", {
            parts: messageInput.parts,
            idempotency_key: messageInput.idempotencyKey
          })
      }
    : getMessagingProvider());
  return messaging.sendDirect({
    chatId: input.chatId,
    parts: [{ type: "text", value: text }],
    idempotencyKey: input.idempotencyKey
  });
}
