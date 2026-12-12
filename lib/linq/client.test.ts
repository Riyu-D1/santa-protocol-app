import { describe, expect, it, vi } from "vitest";
import { createLinqClient } from "./client";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("[MOCK] Linq client", () => {
  it("uses the partner root once even when LINQ_API_BASE already ends in /v3", async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      void _input;
      void _init;
      return jsonResponse({ chat: { id: "chat-1", message: { id: "message-1" } } });
    });
    const client = createLinqClient({
      apiKey: "mock-linq-key",
      baseUrl: "https://linq.example/api/partner/v3",
      fetchImpl: fetchImpl as typeof fetch
    });

    const result = await client.createChat({
      from: "+15550009999",
      to: ["+15550000001"],
      message: { parts: [{ type: "text", value: "Hello" }], idempotency_key: "mock-key" }
    });

    expect(result).toEqual({ chatId: "chat-1", messageId: "message-1" });
    expect(fetchImpl.mock.calls[0][0]).toBe("https://linq.example/api/partner/v3/chats");
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({
      method: "POST",
      headers: expect.objectContaining({ Authorization: "Bearer mock-linq-key" })
    });
  });

  it("nests outgoing messages and polls in the documented request envelopes", async () => {
    const fetchImpl = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ message: { id: "sent-1" } }))
      .mockResolvedValueOnce(jsonResponse({ message_id: "poll-1", poll: { options: [{ option_id: "opt-1" }] } }, 202));
    const client = createLinqClient({ apiKey: "mock-linq-key", baseUrl: "https://linq.example/api/partner", fetchImpl: fetchImpl as typeof fetch });

    await client.sendMessage("chat-1", { parts: [{ type: "text", value: "Hello" }], idempotency_key: "send-key" });
    await client.createPoll("chat-1", ["$10", "$20"], "poll-key");

    expect(fetchImpl.mock.calls[0][0]).toBe("https://linq.example/api/partner/v3/chats/chat-1/messages");
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toEqual({
      message: { parts: [{ type: "text", value: "Hello" }], idempotency_key: "send-key" }
    });
    expect(fetchImpl.mock.calls[1][0]).toBe("https://linq.example/api/partner/v3/chats/chat-1/polls");
    expect(JSON.parse(String(fetchImpl.mock.calls[1][1]?.body))).toEqual({
      poll: { options: [{ text: "$10" }, { text: "$20" }], idempotency_key: "poll-key" }
    });
  });
});
