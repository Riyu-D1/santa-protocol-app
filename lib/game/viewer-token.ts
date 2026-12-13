import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Viewer tokens gate the live board (`/live/<CODE>?k=<token>`).
 *
 * Spec (final public launch): a per-game random 128-bit token, stored hashed.
 * The host gets the board link privately; anyone without the token gets the
 * same 404 as an unknown game code.
 *
 * WS-D note: the `viewer_token_hash` column lands with the core-data
 * workstream's migration. Until a game row carries one, verification fails
 * closed — the board is never public. Games created before the column exists
 * simply have no board access yet, which is the safe direction.
 */

function salt(): string {
  return process.env.VIEWER_TOKEN_SALT ?? process.env.HANDLE_HASH_SALT ?? "santa-protocol-viewer";
}

export function hashViewerToken(token: string): string {
  return createHash("sha256").update(`${salt()}:${token}`).digest("hex");
}

/** Random 128-bit token for a new game. The engine calls this when a game is created. */
export function mintViewerToken(): string {
  return randomBytes(16).toString("hex");
}

export function isValidTokenShape(token: string | null | undefined): token is string {
  return typeof token === "string" && /^[0-9a-f]{32}$/.test(token);
}

/**
 * True only when the presented token matches the game's stored hash.
 * Anything missing — token, column, hash — fails closed.
 */
export function verifyViewerToken(game: unknown, token: string | null | undefined): boolean {
  if (!isValidTokenShape(token)) return false;
  if (!game || typeof game !== "object") return false;
  const stored = (game as { viewer_token_hash?: unknown }).viewer_token_hash;
  if (typeof stored !== "string" || stored.length !== 64) return false;
  const presented = hashViewerToken(token);
  try {
    return timingSafeEqual(Buffer.from(presented, "utf8"), Buffer.from(stored, "utf8"));
  } catch {
    return false;
  }
}
