import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createTwilioMessagingProvider } from "./twilio";

const env = {
  TWILIO_ACCOUNT_SID: "AC123",
  TWILIO_AUTH_TOKEN: "token",
  TWILIO_FROM_NUMBERS: "+15550001000,+15550001001"
};

function okFetch() {
  return vi.fn(async () => new Response(JSON.stringify({ sid: "SM123" }), { status: 201 })) as unknown as typeof fetch;
}

function formBodies(fetchImpl: typeof fetch): URLSearchParams[] {
  return vi.mocked(fetchImpl).mock.calls.map((call) => new URLSearchParams(call[1]?.body as string));
}

describe("[MOCK] Twilio messaging provider", () => {
  it("fans out group creation as individual SMS sends from a sticky pooled sender", async () => {
    const fetchImpl = okFetch();
    const provider = createTwilioMessagingProvider({ env, fetchImpl });

    const group = await provider.createGroup({
      gameId: "game-1",
      code: "ABCD",
      recipients: [{ handle: "+15550000001" }, { handle: "+15550000002" }],
      openingText: "Crew assembled.",
      idempotencyKey: "group-key"
    });

    expect(group).toMatchObject({ groupId: "twilio-fanout:game-1", fanout: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const bodies = formBodies(fetchImpl);
    expect(bodies.map((body) => body.get("To"))).toEqual(["+15550000001", "+15550000002"]);
    expect(bodies[0].get("Body")).toBe("[Santa · ABCD] Crew assembled.");
    expect(bodies[0].get("From")).toBe(bodies[1].get("From"));
    expect(bodies[0].get("From")).toMatch(/^\+1555000100[01]$/);
  });


  it("uses dedicated group pool numbers as fan-out thread identities and parses replies as group inbound", async () => {
    const fetchImpl = okFetch();
    const groupEnv = { ...env, TWILIO_GROUP_FROM_NUMBERS: "+15550001999" };
    const provider = createTwilioMessagingProvider({ env: groupEnv, fetchImpl });

    const group = await provider.createGroup({
      gameId: "game-1",
      code: "ABCD",
      recipients: [{ handle: "+15550000001" }],
      openingText: "Crew assembled.",
      idempotencyKey: "group-key"
    });

    expect(group.groupId).toBe("twilio-fanout:+15550001999");
    expect(formBodies(fetchImpl)[0].get("From")).toBe("+15550001999");

    const inbound = new URLSearchParams({
      MessageSid: "SM-group-inbound",
      From: "+15550000001",
      To: "+15550001999",
      Body: "hello group",
      NumMedia: "0"
    }).toString();
    expect(await provider.parseInbound({ rawBody: inbound, headers: new Headers() })).toMatchObject({
      isGroup: true,
      chatId: "twilio-fanout:+15550001999",
      text: "hello group"
    });
  });

  it("excludes the original sender from relay fan-out and does not double-prefix relayed text", async () => {
    const fetchImpl = okFetch();
    const provider = createTwilioMessagingProvider({ env, fetchImpl });

    await provider.sendGroup({
      gameId: "game-1",
      groupId: "twilio-fanout:game-1",
      code: "ABCD",
      recipients: [
        { handle: "+15550000001", displayName: "Sam" },
        { handle: "+15550000002", displayName: "Alex" }
      ],
      senderHandle: "+15550000001",
      senderDisplayName: "Sam",
      parts: [{ type: "text", value: "[Santa · ABCD] Sam: hello" }],
      idempotencyKey: "relay-key"
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const body = formBodies(fetchImpl)[0];
    expect(body.get("To")).toBe("+15550000002");
    expect(body.get("Body")).toBe("[Santa · ABCD] Sam: hello");
  });

  it("continues fan-out after a permanent recipient rejection", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: "unsubscribed" }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ sid: "SM-later" }), { status: 201 })) as unknown as typeof fetch;
    const provider = createTwilioMessagingProvider({ env, fetchImpl });

    const result = await provider.sendGroup({
      gameId: "game-1",
      groupId: "twilio-fanout:game-1",
      code: "ABCD",
      recipients: [{ handle: "+15550000001" }, { handle: "+15550000002" }],
      parts: [{ type: "text", value: "hello" }],
      idempotencyKey: "relay-key"
    });

    expect(result.messageId).toBe("SM-later");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(formBodies(fetchImpl)[1].get("To")).toBe("+15550000002");
  });

  it("passes group media attachments through fan-out MMS", async () => {
    const fetchImpl = okFetch();
    const provider = createTwilioMessagingProvider({ env, fetchImpl });

    await provider.sendGroup({
      gameId: "game-1",
      groupId: "twilio-fanout:game-1",
      code: "ABCD",
      recipients: [{ handle: "+15550000001" }],
      parts: [
        { type: "text", value: "photo" },
        { type: "media", url: "https://media.example.test/photo.jpg", mime: "image/jpeg" }
      ],
      idempotencyKey: "media-key"
    });

    expect(formBodies(fetchImpl)[0].get("MediaUrl")).toBe("https://media.example.test/photo.jpg");
  });

  it("falls back to numbered text polls", async () => {
    const fetchImpl = okFetch();
    const provider = createTwilioMessagingProvider({ env, fetchImpl });

    const poll = await provider.sendPoll({
      gameId: "game-1",
      chatId: "twilio-fanout:game-1",
      recipients: [{ handle: "+15550000001" }],
      question: "Pick a budget.",
      options: ["$10", "$20"],
      idempotencyKey: "poll-key"
    });

    expect(poll).toMatchObject({ mode: "numbered-text", optionIds: ["1", "2"] });
    const body = formBodies(fetchImpl)[0];
    expect(body.get("Body")).toContain("Pick a budget.\n1. $10\n2. $20");
  });

  it("converts payment cards and link parts into SMS-readable checkout text", async () => {
    const fetchImpl = okFetch();
    const provider = createTwilioMessagingProvider({ env, fetchImpl });

    await provider.sendDirect({
      gameId: "game-1",
      to: "+15550000001",
      parts: [],
      experience: { name: "agentpay", action: "request_payment", params: { checkout_url: "https://pay.example.test/session" } },
      idempotencyKey: "card-key"
    });
    await provider.sendDirect({
      gameId: "game-1",
      to: "+15550000001",
      parts: [{ type: "link", value: "https://pay.example.test/fallback" }],
      idempotencyKey: "link-key"
    });

    const bodies = formBodies(fetchImpl);
    expect(bodies[0].get("Body")).toBe("Pay here: https://pay.example.test/session");
    expect(bodies[1].get("Body")).toBe("https://pay.example.test/fallback");
  });

  it("parses inbound SMS and MMS into the normalized shape", async () => {
    const provider = createTwilioMessagingProvider({ env, fetchImpl: okFetch() });
    const rawBody = new URLSearchParams({
      MessageSid: "SM-inbound",
      From: "+15550000001",
      To: "+15550001000",
      Body: "JOIN ABCD",
      NumMedia: "1",
      MediaUrl0: "https://example.test/photo.jpg",
      MediaContentType0: "image/jpeg"
    }).toString();

    expect(await provider.parseInbound({ rawBody, headers: new Headers() })).toMatchObject({
      kind: "message",
      provider: "twilio",
      messageId: "SM-inbound",
      chatId: "+15550000001",
      senderHandle: "+15550000001",
      recipientHandle: "+15550001000",
      text: "JOIN ABCD",
      media: [{ url: "https://example.test/photo.jpg", mime: "image/jpeg", kind: "image" }]
    });
  });

  it("verifies Twilio webhook signatures against the exact URL and form params", async () => {
    const provider = createTwilioMessagingProvider({ env, fetchImpl: okFetch() });
    const url = "https://santa.example.test/api/messaging/webhook";
    const params = new URLSearchParams({ MessageSid: "SM1", From: "+15550000001", Body: "hello" });
    const payload = url + [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}${value}`).join("");
    const signature = createHmac("sha1", env.TWILIO_AUTH_TOKEN).update(payload).digest("base64");
    const input = { rawBody: params.toString(), headers: new Headers({ "x-twilio-signature": signature }), url };

    expect(await provider.verifyWebhook(input)).toEqual({ ok: true, eventId: "SM1" });
    expect(await provider.verifyWebhook({ ...input, url: "https://other.example.test/api/messaging/webhook" })).toMatchObject({
      ok: false,
      reason: "bad_signature"
    });
  });
});
