import { describe, expect, it } from "vitest";
import { normaliseWebhookPayload, parseJoinText } from "./normalise";

describe("JOIN parsing", () => {
  it("parses JOIN CODE and an optional referral code", () => {
    expect(parseJoinText("join abcd")).toEqual({ code: "ABCD", refCode: undefined });
    expect(parseJoinText("  JOIN ABCD ref123  ")).toEqual({ code: "ABCD", refCode: "ref123" });
  });

  it("parses bare JOIN with any casing or surrounding whitespace", () => {
    expect(parseJoinText("JOIN")).toEqual({ code: null, bare: true });
    expect(parseJoinText("  jOiN\t")).toEqual({ code: null, bare: true });
  });

  it("treats bare START exactly like bare JOIN", () => {
    expect(parseJoinText("START")).toEqual({ code: null, bare: true });
    expect(parseJoinText("  sTaRt\t")).toEqual({ code: null, bare: true });
  });

  it("rejects non-JOIN text", () => {
    expect(parseJoinText("hello")).toBeNull();
  });
});

describe("webhook normalisation", () => {
  it("normalises inbound text and media parts", () => {
    const event = normaliseWebhookPayload({
      event_type: "message.received",
      event_id: "evt",
      data: {
        id: "msg",
        chat: { id: "chat", is_group: false },
        sender_handle: { handle: "+15550000001" },
        parts: [
          { type: "text", value: "hello" },
          { type: "media", url: "https://cdn.example.test/photo.jpg", mime_type: "image/jpeg" }
        ]
      }
    });

    expect(event).toMatchObject({
      kind: "message",
      messageId: "msg",
      chatId: "chat",
      isGroup: false,
      senderHandle: "+15550000001",
      text: "hello",
      media: [{ url: "https://cdn.example.test/photo.jpg", mime: "image/jpeg", kind: "image" }]
    });
  });

  it("normalises poll votes and payment success", () => {
    expect(
      normaliseWebhookPayload({
        event_type: "poll.vote.added",
        data: { message_id: "poll-message", option_id: "option", sender_handle: { handle: "+15550000001" } }
      })
    ).toMatchObject({ kind: "poll.vote", pollMessageId: "poll-message", optionId: "option", op: "add" });

    expect(
      normaliseWebhookPayload({ event_type: "payment.succeeded", data: { id: "payment-request", status: "succeeded" } })
    ).toMatchObject({ kind: "payment", paymentRequestId: "payment-request" });
  });
});
