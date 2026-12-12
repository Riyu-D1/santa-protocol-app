import { gameStates, type GameState } from "@/lib/types/enums";

export interface AdminQuery {
  notice?: string;
  error?: string;
  code?: string;
  state?: string;
  via?: string;
  verdict?: string;
  rule?: string;
  count?: string;
  mock?: string;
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
  "part-a": "Part A refused the demo call.",
  "no-token": "ADMIN_TOKEN is not set.",
  closed: "This demo game is already closed.",
  failed: "The demo action did not complete."
};

function gameCode(value: string | undefined): string | null {
  return value && /^[A-Z0-9]{4}$/.test(value) ? value : null;
}

function gameState(value: string | undefined): GameState | null {
  return value && gameStates.includes(value as GameState) ? (value as GameState) : null;
}

export function readFlash(query: AdminQuery): AdminFlash | null {
  if (query.error && ERRORS[query.error]) {
    return { tone: "error", title: "Not done", body: ERRORS[query.error] ?? "" };
  }

  const code = gameCode(query.code);
  const state = gameState(query.state);
  const via = query.via === "stub" || query.via === "part-a" ? query.via : null;
  const count = query.count && /^\d+$/.test(query.count) ? Number(query.count) : null;
  const verdict = query.verdict === "block" || query.verdict === "allow" || query.verdict === "rewrite" ? query.verdict : null;
  const rule = query.rule && /^G[1-7]$/.test(query.rule) ? query.rule : null;
  const gameLabel = code ?? "the demo game";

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
  if (query.notice === "advanced") {
    const next = state ?? "the next state";
    if (via === "stub") {
      return {
        tone: "warn",
        title: "STUB",
        body: `Part A /api/demo/advance is not mounted. The stub moved ${gameLabel} to ${next}.`
      };
    }
    return {
      tone: "ok",
      title: "DEMO",
      body: state ? `Part A advanced ${gameLabel} to ${state}.` : `Part A accepted the advance for ${gameLabel}.`
    };
  }
  if (query.notice === "leak") {
    if (via === "stub") {
      return {
        tone: "warn",
        title: "STUB",
        body: `Part A /api/demo/leak is not mounted. No leak was sent for ${gameLabel}.`
      };
    }
    const mock = query.mock === "1" ? "MOCK. " : "";
    if (verdict === "block") {
      return {
        tone: "ok",
        title: "BLOCKED",
        body: `${mock}Demo leak for ${gameLabel} was blocked${rule ? ` (${rule})` : ""}. No message was sent.`
      };
    }
    return {
      tone: "ok",
      title: "DEMO",
      body: `${mock}Demo leak for ${gameLabel} returned ${verdict ?? "a verdict"}${rule ? ` (${rule})` : ""}. No message was sent.`
    };
  }
  if (query.notice === "paid") {
    const marked = count ?? 0;
    return {
      tone: "warn",
      title: "MOCK",
      body: `Marked ${marked} demo ${marked === 1 ? "payment" : "payments"} paid. No money moved.`
    };
  }
  if (query.notice === "outside") {
    return { tone: "ok", title: "Updated", body: "Outside-user flag saved." };
  }
  return null;
}
