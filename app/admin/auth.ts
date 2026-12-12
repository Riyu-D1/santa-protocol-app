import { createHash, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE = "sp_admin";
const SESSION_PREFIX = "santa-protocol-admin:";

export function tokensMatch(provided: string, expected: string | undefined): boolean {
  if (!expected || provided.length === 0 || provided.length > 256) return false;
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

export function sessionValue(token: string): string {
  return createHash("sha256").update(`${SESSION_PREFIX}${token}`).digest("hex");
}

export function sessionMatches(cookie: string | undefined, token: string | undefined): boolean {
  if (!cookie || !token) return false;
  return tokensMatch(cookie, sessionValue(token));
}

export function readProvidedToken(request: Request): string | null {
  const authorization = request.headers.get("authorization");
  if (authorization?.toLowerCase().startsWith("bearer ")) {
    const token = authorization.slice(7).trim();
    return token.length > 0 ? token : null;
  }
  const header = request.headers.get("x-admin-token")?.trim();
  return header ? header : null;
}

export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    const key = part.slice(0, separator).trim();
    if (key !== name) continue;
    return decodeURIComponent(part.slice(separator + 1).trim());
  }
  return undefined;
}
