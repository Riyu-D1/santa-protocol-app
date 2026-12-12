import { describe, expect, it } from "vitest";
import { signLinqWebhookBodyForTest, verifyLinqWebhookSignature } from "./signature";

const keyBytes = Buffer.from("santa-protocol-test-key");
const secret = `whsec_${keyBytes.toString("base64")}`;
const body = JSON.stringify({ event_type: "message.received", data: {} });
const eventId = "evt_test_1";

function headersFor(timestampSeconds: number, signature: string): Headers {
  return new Headers({
    "webhook-id": eventId,
    "webhook-timestamp": String(timestampSeconds),
    "webhook-signature": signature
  });
}

describe("Linq webhook signature verification", () => {
  it("accepts a valid Standard Webhooks signature", () => {
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signLinqWebhookBodyForTest(body, eventId, timestamp, secret);
    expect(verifyLinqWebhookSignature(body, headersFor(timestamp, signature), secret)).toEqual({ ok: true, eventId });
  });

  it("rejects a bad signature", () => {
    const timestamp = Math.floor(Date.now() / 1000);
    expect(verifyLinqWebhookSignature(body, headersFor(timestamp, "v1,bad"), secret)).toMatchObject({
      ok: false,
      reason: "bad_signature"
    });
  });

  it("rejects a replayed timestamp older than five minutes", () => {
    const timestamp = Math.floor(Date.now() / 1000) - 301;
    const signature = signLinqWebhookBodyForTest(body, eventId, timestamp, secret);
    expect(verifyLinqWebhookSignature(body, headersFor(timestamp, signature), secret)).toMatchObject({
      ok: false,
      reason: "stale_timestamp"
    });
  });
});
