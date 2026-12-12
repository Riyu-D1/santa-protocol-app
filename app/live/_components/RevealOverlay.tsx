"use client";

import confetti from "canvas-confetti";
import { useEffect } from "react";
import type { PublicPair } from "../_lib/public-view";
import styles from "../live.module.css";

const COLOURS = ["#C8102E", "#FFFFFF", "#A3A3A3", "#6B6B6B"];

export function RevealOverlay({
  open,
  pairs,
  onClose
}: {
  open: boolean;
  pairs: PublicPair[];
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    const burst = confetti({
      particleCount: 70,
      spread: 68,
      startVelocity: 32,
      ticks: 48,
      gravity: 1.15,
      scalar: 0.85,
      colors: COLOURS,
      origin: { y: 0.4 },
      disableForReducedMotion: true
    });
    return () => {
      void burst;
      confetti.reset();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Gifts revealed">
      <div className={styles.overlayCard}>
        <p className={styles.revealWord}>Gifts revealed</p>
        <p>Ho ho. Here&apos;s who is giving a gift to whom.</p>
        <div>
          {pairs.map((pair) => (
            <p key={`${pair.giverLabel}-${pair.receiverLabel}`} className={`${styles.pair} ${styles.pairIn}`}>
              <span>{pair.giverLabel}</span>
              <span className={styles.muted}>gives to {pair.receiverLabel}</span>
            </p>
          ))}
        </div>
        <button type="button" className={styles.button} onClick={onClose}>
          Show the board
        </button>
      </div>
    </div>
  );
}
