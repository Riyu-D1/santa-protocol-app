import { createHmac, timingSafeEqual } from "node:crypto";

export function twilioSignature(authToken: string, url: string, params: URLSearchParams): string {
  const sorted = [...params.entries()].sort(([left], [right]) => left.localeCompare(right));
  return createHmac("sha1", authToken).update(url + sorted.map(([key, value]) => `${key}${value}`).join("")).digest("base64");
}

export function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
