import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLinqClient, LinqApiError } from "./client";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function unusedFetchImpl() {
  return vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
}

describe("[MOCK] Linq client", () => {
  beforeEach(() => {
    // These tests exercise the real HTTP path even if the shell exports LINQ_REHEARSAL.
    vi.stubEnv("LINQ_REHEARSAL", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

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

  it("adds and removes participants with the documented endpoints and handle body", async () => {
    const fetchImpl = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockImplementation(async () => jsonResponse({ status: "accepted", message: "Participant addition queued" }, 202));
    const client = createLinqClient({ apiKey: "mock-linq-key", baseUrl: "https://linq.example/api/partner", fetchImpl: fetchImpl as typeof fetch });

    await client.addParticipant("chat-1", "+15550000001");
    await client.removeParticipant("chat 1", "+15550000001");

    expect(fetchImpl.mock.calls[0][0]).toBe("https://linq.example/api/partner/v3/chats/chat-1/participants");
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ method: "POST" });
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toEqual({ handle: "+15550000001" });
    expect(fetchImpl.mock.calls[1][0]).toBe("https://linq.example/api/partner/v3/chats/chat%201/participants");
    expect(fetchImpl.mock.calls[1][1]).toMatchObject({ method: "DELETE" });
    expect(JSON.parse(String(fetchImpl.mock.calls[1][1]?.body))).toEqual({ handle: "+15550000001" });
  });

  it("rehearsal mode no-ops participant management successfully", async () => {
    vi.stubEnv("LINQ_REHEARSAL", "true");
    const client = createLinqClient({ apiKey: "mock-linq-key", baseUrl: "https://linq.example/api/partner" });
    await expect(client.addParticipant("chat-1", "+15550000001")).resolves.toBeUndefined();
    await expect(client.removeParticipant("chat-1", "+15550000001")).resolves.toBeUndefined();
  });
});

describe("[MOCK] Linq client rehearsal mode", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns test-labelled ids without any network fetch when LINQ_REHEARSAL is true", async () => {
    vi.stubEnv("LINQ_REHEARSAL", "true");
    const fetchImpl = unusedFetchImpl();
    vi.stubGlobal("fetch", fetchImpl);
    // No apiKey on purpose: rehearsal mode must not require real secrets.
    const client = createLinqClient({ fetchImpl: fetchImpl as typeof fetch });

    const chat = await client.createChat({
      from: "+15550009999",
      to: ["+15550000001"],
      message: { parts: [{ type: "text", value: "Hello" }], idempotency_key: "mock-key" }
    });
    expect(chat.chatId).toMatch(/^rehearsal-[a-f0-9]{12}-chat-\d+$/);
    expect(chat.messageId).toMatch(/^rehearsal-[a-f0-9]{12}-message-\d+$/);

    await expect(client.updateChat(chat.chatId, { display_name: "Rehearsal group" })).resolves.toBeUndefined();

    const sent = await client.sendMessage(chat.chatId, { parts: [{ type: "text", value: "Hello" }] });
    expect(sent.messageId).toMatch(/^rehearsal-[a-f0-9]{12}-message-\d+$/);
    expect(sent.messageId).not.toBe(chat.messageId);

    const poll = await client.createPoll(chat.chatId, ["$10", "$20", "$30"], "poll-key");
    expect(poll.messageId).toMatch(/^rehearsal-[a-f0-9]{12}-poll-\d+$/);
    expect(poll.optionIds).toEqual([1, 2, 3].map((index) => `${poll.messageId}-option-${index}`));

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("gives distinct clients distinct ids so parallel or repeated games cannot collide", async () => {
    vi.stubEnv("LINQ_REHEARSAL", "true");
    const first = createLinqClient();
    const second = createLinqClient();
    const input = {
      from: "+15550009999",
      to: ["+15550000001"],
      message: { parts: [{ type: "text" as const, value: "Hello" }] }
    };

    const firstChat = await first.createChat(input);
    const secondChat = await second.createChat(input);
    expect(secondChat.chatId).not.toBe(firstChat.chatId);
    expect(secondChat.messageId).not.toBe(firstChat.messageId);

    const firstPoll = await first.createPoll(firstChat.chatId, ["$10", "$20"], "poll-key");
    const secondPoll = await second.createPoll(secondChat.chatId, ["$10", "$20"], "poll-key");
    expect(secondPoll.messageId).not.toBe(firstPoll.messageId);
    expect(secondPoll.optionIds).toEqual([1, 2].map((index) => `${secondPoll.messageId}-option-${index}`));
  });

  it("throws a LinqApiError from getPoll so callers use their local tally fallback", async () => {
    vi.stubEnv("LINQ_REHEARSAL", "true");
    const fetchImpl = unusedFetchImpl();
    const client = createLinqClient({ fetchImpl: fetchImpl as typeof fetch });

    await expect(client.getPoll("rehearsal-poll-1")).rejects.toBeInstanceOf(LinqApiError);
    await expect(client.getPoll("rehearsal-poll-1")).rejects.toThrow(/rehearsal mode: poll tallies are unavailable/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("throws a clear rehearsal unsupported error from createWebhookSubscription", async () => {
    vi.stubEnv("LINQ_REHEARSAL", "true");
    const fetchImpl = unusedFetchImpl();
    const client = createLinqClient({ fetchImpl: fetchImpl as typeof fetch });

    await expect(
      client.createWebhookSubscription({ target_url: "https://linq.example/webhook", subscribed_events: ["message.received"] })
    ).rejects.toThrow(/rehearsal mode: webhook subscriptions are unsupported/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each(["false", "1", "TRUE"])("uses the real HTTP client when LINQ_REHEARSAL is %s", async (value) => {
    vi.stubEnv("LINQ_REHEARSAL", value);
    const fetchImpl = unusedFetchImpl().mockResolvedValue(jsonResponse({ chat: { id: "chat-1", message: { id: "message-1" } } }));
    const client = createLinqClient({ apiKey: "mock-linq-key", baseUrl: "https://linq.example/api/partner", fetchImpl: fetchImpl as typeof fetch });

    const result = await client.createChat({
      from: "+15550009999",
      to: ["+15550000001"],
      message: { parts: [{ type: "text", value: "Hello" }] }
    });

    expect(result).toEqual({ chatId: "chat-1", messageId: "message-1" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("uses the real HTTP client when LINQ_REHEARSAL is absent", async () => {
    vi.stubEnv("LINQ_REHEARSAL", undefined);
    const fetchImpl = unusedFetchImpl().mockResolvedValue(jsonResponse({ chat: { id: "chat-1", message: { id: "message-1" } } }));
    const client = createLinqClient({ apiKey: "mock-linq-key", baseUrl: "https://linq.example/api/partner", fetchImpl: fetchImpl as typeof fetch });

    const result = await client.createChat({
      from: "+15550009999",
      to: ["+15550000001"],
      message: { parts: [{ type: "text", value: "Hello" }] }
    });

    expect(result).toEqual({ chatId: "chat-1", messageId: "message-1" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toBe("https://linq.example/api/partner/v3/chats");
  });
});
