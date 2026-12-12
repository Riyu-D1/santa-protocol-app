"use client";

import { motion } from "motion/react";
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
  return (
    <section className={styles.strip} aria-label="Guardian block">
      <motion.p
        className={styles.stamp}
        initial={{ scale: 1.15, rotate: -8 }}
        animate={{ scale: 1, rotate: -6 }}
        transition={{ duration: animate ? 0.35 : 0, ease: "easeOut" }}
      >
        Blocked
      </motion.p>
      <p className={styles.rule}>{block.ruleId}</p>
      <p>{block.redactedText}</p>
      <p className={styles.muted}>{block.reason}</p>
      <p className={styles.counter}>Leaks blocked: {padCount(leaksBlocked)}</p>
    </section>
  );
}
