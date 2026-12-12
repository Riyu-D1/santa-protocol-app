import { createHash } from "node:crypto";

/**
 * Canonical handle normalisation and hashing (final spec 2.7).
 *
 * Handles are stored normalised everywhere: E.164 for phone numbers, lowercase
 * for email handles (iMessage senders can be email addresses). The opt-out
 * list is keyed by a salted SHA-256 of the normalised handle so a STOPped
 * number stays blocked even after every other row for them is deleted.
 *
 * HANDLE_HASH_SALT comes from env. In production the salt is mandatory: without
 * it the hashes are trivially reversible by guessing numbers, so we refuse the
 * public development fallback there.
 */

const devFallbackSalt = "santa-protocol-dev-only-insecure-salt";

export class MissingHashSaltError extends Error {
  constructor() {
    super("HANDLE_HASH_SALT must be set in production; refusing the public development fallback");
    this.name = "MissingHashSaltError";
  }
}

export function hashSalt(): string {
  const configured = process.env.HANDLE_HASH_SALT;
  if (configured && configured.length > 0) return configured;
  if (process.env.NODE_ENV === "production") throw new MissingHashSaltError();
  return devFallbackSalt;
}

export function isEmailHandle(handle: string): boolean {
  return handle.trim().includes("@");
}

/**
 * Normalises a raw provider handle. Phone: strips visual formatting and keeps a
 * single leading plus. Email: lowercase, trimmed. Anything else: trimmed and
 * lowercased so hashes never diverge over casing noise.
 *
 * Note: this does not invent country codes — full E.164 conversion for
 * nationally formatted numbers is the messaging adapter's job
 * (`MessagingProvider.normaliseHandle`); both must produce identical output
 * for already-international input, which is what tests pin down.
 */
export function normaliseHandle(handle: string): string {
  const trimmed = handle.trim();
  if (!trimmed) return trimmed;
  if (trimmed.includes("@")) return trimmed.toLowerCase();
  if (!/^[\d+\s().-]+$/.test(trimmed)) return trimmed.toLowerCase();
  const compact = trimmed.replace(/[\s().-]/g, "");
  if (compact.startsWith("+")) return `+${compact.slice(1).replace(/\+/g, "")}`;
  return compact;
}

export function handleHash(handle: string, saltOverride?: string): string {
  const salt = saltOverride ?? hashSalt();
  return createHash("sha256").update(`${salt}:${normaliseHandle(handle)}`).digest("hex");
}

export function handleLast4(handle: string): string {
  const normalised = normaliseHandle(handle);
  if (normalised.includes("@")) {
    const local = normalised.split("@")[0] ?? "";
    return local.slice(-4) || "0000";
  }
  const digits = normalised.replace(/\D/g, "");
  return digits.slice(-4) || "0000";
}

/** Masked form safe for logs and admin screens, e.g. "+1 •••• 234" style. */
export function maskHandle(handle: string): string {
  const normalised = normaliseHandle(handle);
  if (normalised.includes("@")) {
    const [local, domain] = normalised.split("@");
    return `${local.slice(0, 1)}•••@${domain ?? ""}`;
  }
  if (normalised.length <= 4) return "••••";
  return `•••${normalised.slice(-4)}`;
}
