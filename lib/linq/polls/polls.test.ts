import { describe, expect, it, vi } from "vitest";
import { createPoll } from "./index";
import type { LinqMessageContent } from "../client";

describe("[MOCK] createPoll", () => {
  it("sends the question first, then creates the poll with idempotency keys", async () => {
    const calls: string[] = [];
    const sendMessage = vi.fn(async (_chatId: string, _message: LinqMessageContent) => {
      void _chatId;
      void _message;
      calls.push("question");
      return { messageId: "question-message" };
    });
    const createLinqPoll = vi.fn(async (_chatId: string, _options: string[], _idempotencyKey: string) => {
      void _chatId;
      void _options;
      void _idempotencyKey;
      calls.push("poll");
      return { messageId: "poll-message", optionIds: ["opt-1", "opt-2"] };
    });

    const result = await createPoll("chat-1", "Pick a budget cap.", ["$10", "$20"], {
      linq: { sendMessage, createPoll: createLinqPoll }
    });

    expect(calls).toEqual(["question", "poll"]);
    expect(result).toEqual({ messageId: "poll-message", optionIds: ["opt-1", "opt-2"], mode: "native" });
    expect(String(sendMessage.mock.calls[0][1].idempotency_key)).toMatch(/^poll:chat-1:.*:question$/);
    expect(String(createLinqPoll.mock.calls[0][2])).toMatch(/^poll:chat-1:.*:poll$/);
  });
});
