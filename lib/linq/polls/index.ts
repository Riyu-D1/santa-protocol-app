import { createHash } from "node:crypto";
import { createLinqClient, type LinqClient } from "../client";
import type { CreatePollResult } from "../../types";

export interface CreatePollDependencies {
  linq?: Pick<LinqClient, "sendMessage" | "createPoll">;
  skipQuestion?: boolean;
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
  const linq = deps.linq ?? createLinqClient();
  const key = pollKey(chatId, question, options);

  if (!deps.skipQuestion) {
    await linq.sendMessage(chatId, {
      parts: [{ type: "text", value: question }],
      idempotency_key: `${key}:question`
    });
  }
  return linq.createPoll(chatId, options, `${key}:poll`);
}
