import { describe, expect, it, vi } from "vitest";
import { createFakeMessagingProvider } from "./fake";

const recipients = [
  { handle: "+15550000001", displayName: "Sam" },
  { handle: "+15550000002", displayName: "Alex" }
];

describe("[MOCK] fake messaging provider", () => {
  it("fans out group creation with clear thread prefixes and a sticky sender", async () => {
    const provider = createFakeMessagingProvider({
      env: {
        FAKE_NATIVE_GROUPS: "false",
        FAKE_FROM_NUMBERS: "+15550001000,+15550001001"
      }
    });

    const group = await provider.createGroup({
      gameId: "game-1",
      code: "ABCD",
      recipients,
      openingText: "Crew assembled.",
      idempotencyKey: "group-key"
    });

    expect(group).toMatchObject({ groupId: "fake-fanout:game-1", fanout: true });
    expect(provider.sent).toHaveLength(2);
    expect(provider.sent.map((message) => message.to)).toEqual(recipients.map((recipient) => recipient.handle));
    expect(provider.sent[0].text).toBe("[Santa · ABCD] Crew assembled.");
    expect(provider.sent[0].from).toBe(provider.sent[1].from);

    await provider.sendDirect({
      gameId: "game-1",
      to: "+15550000001",
      chatId: "dm-1",
      parts: [{ type: "text", value: "hello" }],
      idempotencyKey: "direct-key"
    });
    expect(provider.sent.at(-1)?.from).toBe(provider.sent[0].from);
  });

  it("uses numbered text options for poll fallback and posts to the optional HTTP inbox", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true });
    const provider = createFakeMessagingProvider({
      env: { FAKE_NATIVE_GROUPS: "false", FAKE_MESSAGING_INBOX_URL: "https://example.test/inbox" },
      fetchImpl: fetchImpl as unknown as typeof fetch
    });

    const poll = await provider.sendPoll({
      gameId: "game-1",
      chatId: "fake-fanout:game-1",
      recipients,
      question: "Pick a budget.",
      options: ["$10", "$20"],
      includeQuestion: false,
      idempotencyKey: "poll-key"
    });

    expect(poll).toMatchObject({ mode: "numbered-text", optionIds: ["1", "2"] });
    expect(provider.sent[0].text).toContain("1. $10\n2. $20");
    expect(provider.sent[0].text).not.toContain("Pick a budget.");
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://example.test/inbox",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("parses normalized inbound messages and verifies the optional shared secret", async () => {
    const provider = createFakeMessagingProvider({ env: { FAKE_WEBHOOK_SECRET: "secret" } });
    const input = {
      rawBody: JSON.stringify({
        event_id: "event-1",
        message_id: "message-1",
        chat_id: "chat-1",
        from: "+15550000001",
        text: "JOIN ABCD",
        media: [{ url: "https://example.test/photo.jpg", mime: "image/jpeg", kind: "image" }]
      }),
      headers: new Headers({ "x-fake-messaging-secret": "secret" })
    };

    expect(await provider.verifyWebhook(input)).toEqual({ ok: true, eventId: "event-1" });
    expect(await provider.parseInbound(input)).toMatchObject({
      kind: "message",
      provider: "fake",
      eventId: "event-1",
      senderHandle: "+15550000001",
      text: "JOIN ABCD",
      media: [{ mime: "image/jpeg", kind: "image" }]
    });
    expect(await provider.verifyWebhook({ ...input, headers: new Headers() })).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("refuses unauthenticated fake webhooks in production", async () => {
    const provider = createFakeMessagingProvider({ env: { NODE_ENV: "production" } });
    const input = { rawBody: JSON.stringify({ event_id: "event-prod" }), headers: new Headers() };

    expect(await provider.verifyWebhook(input)).toEqual({ ok: false, reason: "webhook_not_configured" });
  });
});
