"use client";

import type { SceneBeat, SceneSnapshot } from "../../../../_lib/beats";
import { TREE_POSITION } from "../layout";
import { Tag } from "./shared";
import styles from "./beats.module.css";

/**
 * Reveal: one gift-tag card by the tree. Pair visibility itself is the core
 * host-controlled SHOW PAIRS feature; the old confetti theatrics are removed
 * because reveal effects are experimental/off in the public product.
 */

const MAX_ROWS = 8;

export interface RevealProps {
  beat: SceneBeat | null;
  snapshot: SceneSnapshot;
}

export function Reveal({ snapshot }: RevealProps) {
  const pairs = snapshot.revealed && snapshot.pairs && snapshot.pairs.length > 0 ? snapshot.pairs : null;
  if (!pairs) return null;
  const rows = pairs.slice(0, MAX_ROWS);
  const more = pairs.length - rows.length;

  return (
    <group>
      <Tag position={[TREE_POSITION[0], 3.2, TREE_POSITION[2] + 0.8]}>
        <div className={styles.giftTag}>
          {rows.map((pair, i) => (
            <div key={`${pair.giverLabel}-${pair.receiverLabel}-${i}`}>
              <span className={styles.tagTitle}>{pair.giverLabel}</span> gives to{" "}
              <span className={styles.tagTitle}>{pair.receiverLabel}</span>
            </div>
          ))}
          {more > 0 && (
            <span className={styles.tagSub}>
              +<span className={styles.count}>{more}</span> more
            </span>
          )}
        </div>
      </Tag>
    </group>
  );
}
