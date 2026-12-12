import { createHmac, timingSafeEqual } from "node:crypto";

const toleranceMs = 5 * 60 * 1000;

export type SignatureVerification =
  | { ok: true; eventId: string }
  | { ok: false; reason: "missing_headers" | "stale_timestamp" | "bad_timestamp" | "bad_signature" | "bad_secret" };

function signaturesFromHeader(header: string): string[] {
  return header
    .split(/\s+/)
    .map((part) => part.trim())
    .filter((part) => part.startsWith("v1,"))
    .map((part) => part.slice(3))
    .filter(Boolean);
}

export function verifyLinqWebhookSignature(
  rawBody: string,
  headers: Pick<Headers, "get">,
  secret: string,
  now: Date = new Date()
): SignatureVerification {
  const eventId = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  const signatureHeader = headers.get("webhook-signature");
  if (!eventId || !timestamp || !signatureHeader) return { ok: false, reason: "missing_headers" };

  const timestampMs = Number(timestamp) * 1000;
  if (!Number.isFinite(timestampMs)) return { ok: false, reason: "bad_timestamp" };
  if (Math.abs(now.getTime() - timestampMs) > toleranceMs) return { ok: false, reason: "stale_timestamp" };

  const encodedSecret = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  let key: Buffer;
  try {
    key = Buffer.from(encodedSecret, "base64");
    if (key.length === 0) return { ok: false, reason: "bad_secret" };
  } catch {
    return { ok: false, reason: "bad_secret" };
  }

  const expected = createHmac("sha256", key).update(`${eventId}.${timestamp}.${rawBody}`).digest("base64");
  const expectedBytes = Buffer.from(expected, "utf8");
  return signaturesFromHeader(signatureHeader).some((candidate) => {
    const candidateBytes = Buffer.from(candidate, "utf8");
    return candidateBytes.length === expectedBytes.length && timingSafeEqual(candidateBytes, expectedBytes);
  })
    ? { ok: true, eventId }
    : { ok: false, reason: "bad_signature" };
}

export function signLinqWebhookBodyForTest(rawBody: string, eventId: string, timestampSeconds: number, secret: string): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  return `v1,${createHmac("sha256", key).update(`${eventId}.${timestampSeconds}.${rawBody}`).digest("base64")}`;
}
