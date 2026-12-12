import { createLinqClient, type LinqClient } from "../client";

export interface SystemTextMessage {
  chatId: string;
  text: string;
  idempotencyKey: string;
}

export interface SystemTextDependencies {
  linq?: Pick<LinqClient, "sendMessage">;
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

  return (deps.linq ?? createLinqClient()).sendMessage(input.chatId, {
    parts: [{ type: "text", value: text }],
    idempotency_key: input.idempotencyKey
  });
}
