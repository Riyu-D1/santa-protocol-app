"use client";

import { useEffect, useState } from "react";
import {
  formatBadgeReading,
  readingFromTelemetry,
  type BadgeReading,
  type BadgeReply
} from "../_lib/nebius-badge";
import styles from "../live.module.css";

const CATALOGUE = "https://tokenfactory.nebius.com/";

export function LiveNebiusBadge({ replies }: { replies: BadgeReply[] }) {
  const [live, setLive] = useState<BadgeReading | null>(null);
  const newest = replies[0]?.id ?? "";

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch("/api/ai/telemetry", { cache: "no-store" });
        if (!response.ok) {
          if (!cancelled) setLive(null);
          return;
        }
        const reading = readingFromTelemetry(await response.json());
        if (!cancelled) setLive(reading);
      } catch {
        if (!cancelled) setLive(null);
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [newest]);

  const reading = live;

  // Hidden until there is a real, non-MOCK telemetry reading: a permanently fake
  // "MOCK | — ms" badge reads as invented data, and an empty board should stay quiet.
  if (!reading) return null;

  return (
    <div className={styles.badge} data-nebius-badge="true" data-nebius-source={reading.mock ? "mock" : "telemetry"}>
      {reading.mock ? <span className={`${styles.chip} ${styles.chipMock}`}>Mock</span> : null}
      <span>{formatBadgeReading(reading)}</span>
      <a className={styles.badgeLink} href={CATALOGUE}>
        open model on Nebius
      </a>
    </div>
  );
}
