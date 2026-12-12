import { createCipheriv, createDecipheriv, createHmac, randomBytes, scryptSync } from "node:crypto";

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

function keyMaterial(envValue: string | undefined, purpose: string): Buffer {
  const secret = envValue && envValue.length > 0 ? envValue : devFallbackKey;
  return scryptSync(secret, `santa-protocol:${purpose}`, 32);
}

export function phoneKeyIsDefault(): boolean {
  return !process.env.PHONE_ENC_KEY;
}

export function normalisePhone(phone: string): string {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/[^\d+]/g, "");
  return digits.startsWith("+") ? `+${digits.slice(1).replace(/\+/g, "")}` : digits;
}

export function last4(phone: string): string {
  const digits = normalisePhone(phone).replace(/\D/g, "");
  return digits.slice(-4) || "0000";
}

export function hashPhone(phone: string, keyOverride?: string): string {
  const key = keyMaterial(keyOverride ?? process.env.PHONE_HASH_KEY ?? process.env.PHONE_ENC_KEY, "phone-hash");
  return createHmac("sha256", key).update(normalisePhone(phone)).digest("hex");
}

export function encryptPhone(phone: string, keyOverride?: string): string {
  const key = keyMaterial(keyOverride ?? process.env.PHONE_ENC_KEY, "phone-enc");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(normalisePhone(phone), "utf8"), cipher.final()]);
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
