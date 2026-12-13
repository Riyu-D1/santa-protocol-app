"use client";

import confetti from "canvas-confetti";
import { useEffect } from "react";
import styles from "../live.module.css";

const COLOURS = ["#C8102E", "#FFFFFF", "#A3A3A3", "#6B6B6B"];

/**
 * Completion overlay. Pairs are never shown here or anywhere on the board:
 * matches go out in private Santa DMs, so this card only announces that the
 * gift exchange is complete.
 */
export function RevealOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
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
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Gift exchange complete">
      <div className={styles.overlayCard}>
        <p className={styles.revealWord}>Gift exchange complete</p>
        <p>Matches were sent privately. No pairs are shown on this board.</p>
        <button type="button" className={styles.button} onClick={onClose}>
          Show the board
        </button>
      </div>
    </div>
  );
}
