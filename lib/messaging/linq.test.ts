import { describe, expect, it, vi } from "vitest";
import type { LinqClient } from "../linq/client";
import { createLinqMessagingProvider } from "./linq";

function clientMock(): LinqClient {
  return {
    createChat: vi.fn(async () => ({ chatId: "chat-1", messageId: "message-1" })),
    updateChat: vi.fn(async () => undefined),
    sendMessage: vi.fn(async () => ({ messageId: "sent-1" })),
    createPoll: vi.fn(async () => ({ messageId: "poll-1", optionIds: ["opt-1", "opt-2"] })),
    getPoll: vi.fn(async () => []),
    createWebhookSubscription: vi.fn(async () => ({ id: "sub", signing_secret: "secret" }))
  };
}

describe("[MOCK] Linq messaging adapter", () => {
  it("creates native groups through the existing Linq client using a sticky pooled sender", async () => {
    const client = clientMock();
    const provider = createLinqMessagingProvider({
      client,
      env: { LINQ_FROM_NUMBER: "+15550001000", LINQ_FROM_NUMBERS: "+15550001000,+15550001001" }
    });

    const first = await provider.createGroup({
      gameId: "game-1",
      code: "ABCD",
      recipients: [{ handle: "+15550000001" }],
      openingText: "Crew assembled.",
      idempotencyKey: "group-key"
    });

    expect(first).toEqual({ groupId: "chat-1", messageId: "message-1", fanout: false });
    const input = vi.mocked(client.createChat).mock.calls[0][0];
    expect(input.from).toBe("+15550001000");
    expect(input.message.idempotency_key).toBe("group-key");
    expect(client.updateChat).toHaveBeenCalledWith("chat-1", { display_name: "Santa Protocol ABCD" });
  });

  it("returns the group id when Linq rejects only the display-title update", async () => {
    const client = clientMock();
    vi.mocked(client.updateChat).mockRejectedValueOnce(new Error("title rejected"));
    const provider = createLinqMessagingProvider({ client, env: { LINQ_FROM_NUMBER: "+15550001000" } });

    await expect(provider.createGroup({
      gameId: "game-1",
      code: "ABCD",
      recipients: [{ handle: "+15550000001" }],
      openingText: "Crew assembled.",
      idempotencyKey: "group-key"
    })).resolves.toEqual({ groupId: "chat-1", messageId: "message-1", fanout: false });
  });

  it("rejects pool-only multi-line Linq configuration instead of choosing a line players never texted", async () => {
    const provider = createLinqMessagingProvider({
      client: clientMock(),
      env: { LINQ_FROM_NUMBERS: "+15550001000,+15550001001" }
    });

    await expect(provider.createGroup({
      gameId: "game-1",
      code: "ABCD",
      recipients: [{ handle: "+15550000001" }],
      openingText: "Crew assembled.",
      idempotencyKey: "group-key"
    })).rejects.toThrow("inbound-first");
  });

  it("can skip the poll question when the caller already sent it", async () => {
    const client = clientMock();
    const provider = createLinqMessagingProvider({ client, env: {} });

    const result = await provider.sendPoll({
      chatId: "chat-1",
      question: "Pick a budget.",
      options: ["$10", "$20"],
      includeQuestion: false,
      idempotencyKey: "poll-key"
    });

    expect(result).toEqual({ messageId: "poll-1", optionIds: ["opt-1", "opt-2"], mode: "native" });
    expect(client.sendMessage).not.toHaveBeenCalled();
    expect(client.createPoll).toHaveBeenCalledWith("chat-1", ["$10", "$20"], "poll-key:poll");
  });

  it("normalizes Linq payloads with the provider name attached", async () => {
    const provider = createLinqMessagingProvider({ client: clientMock(), env: {} });
    const rawBody = JSON.stringify({
      event_id: "event-1",
      event_type: "message.received",
      data: {
        id: "message-1",
        chat: { id: "chat-1", is_group: false },
        sender_handle: { handle: "+15550000001" },
        parts: [{ type: "text", value: "JOIN ABCD" }]
      }
    });

    expect(await provider.parseInbound({ rawBody, headers: new Headers() })).toMatchObject({
      kind: "message",
      provider: "linq",
      eventId: "event-1",
      messageId: "message-1",
      senderHandle: "+15550000001",
      text: "JOIN ABCD"
    });
  });
});
