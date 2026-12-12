"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import styles from "../live.module.css";

export function CodeForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        const next = code.trim();
        if (!/^[A-Za-z0-9]{1,12}$/.test(next)) {
          setError("Use letters and numbers, up to 12 characters.");
          return;
        }
        setError("");
        router.push(`/live/${encodeURIComponent(next)}`);
      }}
    >
      <label className={styles.field}>
        <span>Game code</span>
        <input
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoCapitalize="characters"
          autoComplete="off"
          maxLength={12}
          required
        />
      </label>
      <button className={styles.button} type="submit">
        Open live view
      </button>
      {error ? <p className={styles.error}>{error}</p> : null}
    </form>
  );
}
