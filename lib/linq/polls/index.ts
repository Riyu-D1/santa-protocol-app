import { createHash } from "node:crypto";
import type { LinqClient } from "../client";
import type { CreatePollResult } from "../../types";
import { getMessagingProvider, type MessagingProvider, type MessagingRecipient, type SendMessagingPollInput } from "../../messaging";

export interface CreatePollDependencies {
  linq?: Pick<LinqClient, "sendMessage" | "createPoll">;
  messaging?: Pick<MessagingProvider, "sendPoll">;
  skipQuestion?: boolean;
  gameId?: string;
  code?: string;
  recipients?: MessagingRecipient[];
}

function pollKey(chatId: string, question: string, options: string[]): string {
  const digest = createHash("sha256").update(`${chatId}:${question}:${options.join("|")}`).digest("hex").slice(0, 24);
  return `poll:${chatId}:${digest}`;
}

export async function createPoll(
  chatId: string,
  question: string,
  options: string[],
  deps: CreatePollDependencies = {}
): Promise<CreatePollResult> {
  if (options.length < 2) throw new Error("A poll needs at least two options");
  const key = pollKey(chatId, question, options);
  const messaging = deps.messaging ?? (deps.linq
    ? {
        async sendPoll(input: SendMessagingPollInput) {
          if (input.includeQuestion !== false) {
            await deps.linq!.sendMessage(input.chatId, {
              parts: [{ type: "text", value: input.question }],
              idempotency_key: `${input.idempotencyKey}:question`
            });
          }
          const result = await deps.linq!.createPoll(input.chatId, input.options, `${input.idempotencyKey}:poll`);
          return { ...result, mode: "native" as const };
        }
      }
    : getMessagingProvider());
  return messaging.sendPoll({
    gameId: deps.gameId,
    code: deps.code,
    chatId,
    recipients: deps.recipients,
    question,
    options,
    includeQuestion: !deps.skipQuestion,
    idempotencyKey: key
  });
}
