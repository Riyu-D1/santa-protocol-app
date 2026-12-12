"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import styles from "../live.module.css";

/**
 * Boards are private behind a per-game viewer token, so the useful input is
 * the full link the host was sent (`/live/<CODE>?k=<token>`). A bare code is
 * still accepted for demo games, but real games need the token.
 */
function parseBoardInput(raw: string): { code: string; token: string | null } | null {
  const value = raw.trim();
  if (!value) return null;

  // Full URL or path paste: /live/<CODE>?k=<token>
  const linkMatch = value.match(/\/live\/([A-Za-z0-9]{1,12})(?:\?.*)?(?:&?k=([0-9a-f]{32}))?/i);
  if (linkMatch) {
    const tokenMatch = value.match(/[?&]k=([0-9a-f]{32})/);
    return { code: linkMatch[1], token: tokenMatch ? tokenMatch[1] : null };
  }

  // "CODE token" or "CODE k=token"
  const parts = value.split(/\s+/);
  if (parts.length === 2 && /^[A-Za-z0-9]{1,12}$/.test(parts[0])) {
    const token = parts[1].replace(/^k=/, "");
    return /^[0-9a-f]{32}$/.test(token) ? { code: parts[0], token } : null;
  }

  if (/^[A-Za-z0-9]{1,12}$/.test(value)) return { code: value, token: null };
  return null;
}

export function CodeForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        const parsed = parseBoardInput(code);
        if (!parsed) {
          setError("Paste the board link your host was sent, or a game code.");
          return;
        }
        setError("");
        const suffix = parsed.token ? `?k=${parsed.token}` : "";
        router.push(`/live/${encodeURIComponent(parsed.code)}${suffix}`);
      }}
    >
      <label className={styles.field}>
        <span>Board link or game code</span>
        <input
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoCapitalize="off"
          autoComplete="off"
          placeholder="/live/ABC234?k=…"
          required
        />
      </label>
      <button className={styles.button} type="submit">
        Open live view
      </button>
      {error ? <p className={styles.error}>{error}</p> : null}
      <p className={styles.muted}>Boards need the secret link from your host — a bare code is not enough for a real game.</p>
    </form>
  );
}
