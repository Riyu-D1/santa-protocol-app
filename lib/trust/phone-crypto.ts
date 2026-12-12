import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

/**
 * Phone-at-rest protection.
 *
 * - `hashPhone`: keyed HMAC-SHA256 of the normalised number. Used for lookups
 *   (suppression list, tombstones) without storing the raw number.
 * - `encryptPhone`/`decryptPhone`: AES-256-GCM with a random IV per value, for
 *   the rare places we must recover the number to send a message.
 *
 * Keys come from env: PHONE_ENC_KEY and PHONE_HASH_KEY (any passphrase; both
 * derive through scrypt). In development they fall back to a fixed, publicly
 * visible passphrase so tests run without env; production must set real ones
 * (documented in .env.example and docs).
 */

const devFallbackKey = "santa-protocol-dev-only-insecure-key";

// scrypt is deliberately slow, so derived keys are memoised per process —
// otherwise hot paths (suppression checks on every outbound flush) would
// re-derive on every call.
const derivedKeys = new Map<string, Buffer>();

function keyMaterial(envValue: string | undefined, purpose: string): Buffer {
  const configured = envValue && envValue.length > 0 ? envValue : undefined;
  if (!configured && process.env.NODE_ENV === "production") {
    throw new Error("PHONE_ENC_KEY/PHONE_HASH_KEY must be set in production; refusing the public development fallback");
  }
  const secret = configured ?? devFallbackKey;
  const cacheKey = `${purpose}:${secret}`;
  const cached = derivedKeys.get(cacheKey);
  if (cached) return cached;
  const derived = scryptSync(secret, `santa-protocol:${purpose}`, 32);
  derivedKeys.set(cacheKey, derived);
  return derived;
}

export function phoneKeyIsDefault(): boolean {
  return !process.env.PHONE_ENC_KEY;
}

// Canonical normalisation and hashing live in handles.ts (final spec 2.7:
// salted SHA-256, HANDLE_HASH_SALT). These aliases keep the original module's
// API working for existing callers; both names refer to one consistent hash.
export { normaliseHandle as normalisePhone, handleLast4 as last4 } from "./handles";
import { handleHash, normaliseHandle as normalisePhoneCanonical } from "./handles";

// Canonical hash: salted SHA-256 per final spec 2.7 (see handles.ts). The
// second parameter is a salt override for tests, kept for API compatibility.
export function hashPhone(phone: string, keyOverride?: string): string {
  return handleHash(phone, keyOverride);
}

export function encryptPhone(phone: string, keyOverride?: string): string {
  const key = keyMaterial(keyOverride ?? process.env.PHONE_ENC_KEY, "phone-enc");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(normalisePhoneCanonical(phone), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64")}.${tag.toString("base64")}.${ciphertext.toString("base64")}`;
}

export function decryptPhone(encrypted: string, keyOverride?: string): string {
  const [version, ivB64, tagB64, dataB64] = encrypted.split(".");
  if (version !== "v1" || !ivB64 || !tagB64 || !dataB64) throw new Error("Malformed encrypted phone value");
  const key = keyMaterial(keyOverride ?? process.env.PHONE_ENC_KEY, "phone-enc");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const plain = Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]);
  return plain.toString("utf8");
}
