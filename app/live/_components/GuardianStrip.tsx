"use client";

import { motion, useReducedMotion } from "motion/react";
import { padCount } from "../_lib/format";
import type { PublicBlock } from "../_lib/public-view";
import styles from "../live.module.css";

export function GuardianStrip({
  block,
  leaksBlocked,
  animate
}: {
  block: PublicBlock;
  leaksBlocked: number;
  animate: boolean;
}) {
  const reduced = useReducedMotion();
  const play = animate && reduced === false;
  const stamp = (
    <p className={styles.stamp} data-stamp={play ? "play" : "rest"}>
      Blocked
    </p>
  );

  return (
    <section className={styles.strip} aria-label="Guardian block">
      {play ? (
        <motion.div
          initial={{ scale: 1.15, rotate: -8, opacity: 0.4 }}
          animate={{ scale: 1, rotate: -6, opacity: 1 }}
          transition={{ duration: 0.35, ease: "easeOut" }}
        >
          {stamp}
        </motion.div>
      ) : (
        stamp
      )}
      <p className={styles.rule}>{block.ruleId}</p>
      <p>{block.redactedText}</p>
      <p className={styles.muted}>{block.reason}</p>
      <p className={styles.counter}>Leaks blocked: {padCount(leaksBlocked)}</p>
    </section>
  );
}
