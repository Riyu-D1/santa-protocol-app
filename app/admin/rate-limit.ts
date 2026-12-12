/**
 * Rate limit for the admin unlock form: 5 attempts per 15 minutes per IP.
 *
 * In-memory, so it is per serverless instance rather than global — an attacker
 * still hits the wall on every instance they touch, and the token comparison
 * itself is constant-time. Documented in docs/DECISIONS.md; a shared store can
 * replace it once the core-data workstream lands one.
 */

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return "unknown";
}

/** True when the attempt is allowed; false when the IP is over the limit. */
export function allowUnlockAttempt(ip: string, now = Date.now()): boolean {
  const bucket = buckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= MAX_ATTEMPTS;
}

/** Successful unlocks reset the budget so operators are never locked out by typos then a correct try. */
export function resetUnlockAttempts(ip: string): void {
  buckets.delete(ip);
}

/** Visible for tests. */
export function unlockAttemptsRemaining(ip: string, now = Date.now()): number {
  const bucket = buckets.get(ip);
  if (!bucket || bucket.resetAt <= now) return MAX_ATTEMPTS;
  return Math.max(0, MAX_ATTEMPTS - bucket.count);
}

/**
 * Origin check for admin form POSTs: when an Origin header is present its host
 * must match the deployment host. Absent Origin (same-site form posts in some
 * browsers always send it; curl does not) is only acceptable because the
 * session cookie itself is required for every mutating intent.
 */
export function originAllowed(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const host = request.headers.get("x-forwarded-host") ?? new URL(request.url).host;
    return originHost === host;
  } catch {
    return false;
  }
}
