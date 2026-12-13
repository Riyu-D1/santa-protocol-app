export interface AdminQuery {
  notice?: string;
  error?: string;
  code?: string;
  count?: string;
}

export interface AdminFlash {
  tone: "ok" | "warn" | "error";
  title: string;
  body: string;
}

const ERRORS: Record<string, string> = {
  denied: "That token does not match.",
  "rate-limited": "Too many attempts. Try again in fifteen minutes.",
  locked: "The admin session is missing.",
  "demo-off": "Demo mode is off.",
  "not-demo": "That game is not a demo game.",
  missing: "That record was not found.",
  db: "The database is not configured, so nothing was changed.",
  "bad-id": "That id is not valid.",
  "no-token": "ADMIN_TOKEN is not set.",
  closed: "This demo game is already closed.",
  failed: "The demo action did not complete."
};

function gameCode(value: string | undefined): string | null {
  return value && /^[A-Z0-9]{6}$/.test(value) ? value : null;
}

export function readFlash(query: AdminQuery): AdminFlash | null {
  if (query.error && ERRORS[query.error]) {
    return { tone: "error", title: "Not done", body: ERRORS[query.error] ?? "" };
  }

  const code = gameCode(query.code);
  const count = query.count && /^\d+$/.test(query.count) ? Number(query.count) : null;

  if (query.notice === "unlocked") {
    return { tone: "ok", title: "Open", body: "Admin session open." };
  }
  if (query.notice === "started") {
    return {
      tone: "ok",
      title: "DEMO",
      body: code ? `Demo game ${code} is open.` : "Demo game is open."
    };
  }
  if (query.notice === "retention") {
    return { tone: "ok", title: "Retention", body: "Retention sweep finished." };
  }
  if (query.notice === "retried") {
    const retried = count ?? 0;
    return { tone: "ok", title: "Retry", body: `Requeued ${retried} failed ${retried === 1 ? "job" : "jobs"}.` };
  }
  if (query.notice === "outside") {
    return { tone: "ok", title: "Updated", body: "Outside-user flag saved." };
  }
  return null;
}
