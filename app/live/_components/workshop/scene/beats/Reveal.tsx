"use client";

import { useEffect, useRef, useState } from "react";
import type confettiFn from "canvas-confetti";
import type { SceneBeat, SceneSnapshot } from "../../../../_lib/beats";
import { TREE_POSITION } from "../layout";
import { useSceneRuntime } from "../runtime";
import { Tag } from "./shared";
import styles from "./beats.module.css";

/**
 * Reveal: confetti once per reveal (canvas-confetti loaded on demand so it stays out of the main
 * chunk), then one gift-tag card by the tree. Pairs render only when snapshot.revealed && snapshot.pairs.
 */

const COLORS = ["#c8102e", "#ffffff", "#8e0b20", "#e4e1dd"];
const MAX_ROWS = 8;

export interface RevealProps {
  beat: SceneBeat | null;
  snapshot: SceneSnapshot;
}

type Confetti = typeof confettiFn;

export function Reveal({ beat, snapshot }: RevealProps) {
  const runtime = useSceneRuntime();
  const [revealedOnMount] = useState(snapshot.revealed);
  const revealBeat = beat?.kind === "reveal" ? beat.id : null;
  const fired = useRef(false);
  const lib = useRef<Confetti | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const alive = useRef(true);

  // Fire once per mounted reveal: on the reveal beat, or on first mount when already revealed.
  useEffect(() => {
    if (fired.current || runtime.reducedMotion) return;
    if (!revealBeat && !revealedOnMount) return;
    fired.current = true;
    void import("canvas-confetti").then((mod) => {
      if (!alive.current) return;
      const confetti = mod.default;
      lib.current = confetti;
      const base = { colors: COLORS, disableForReducedMotion: true, ticks: 220, scalar: 0.9 };
      void confetti({ ...base, particleCount: 70, spread: 55, angle: 60, origin: { x: 0.1, y: 0.7 } });
      void confetti({ ...base, particleCount: 70, spread: 55, angle: 120, origin: { x: 0.9, y: 0.7 } });
      timers.current.push(
        setTimeout(() => {
          if (alive.current) void confetti({ ...base, particleCount: 90, spread: 80, origin: { x: 0.5, y: 0.55 } });
        }, 180)
      );
    });
  }, [revealBeat, revealedOnMount, runtime.reducedMotion]);

  // Stop timers and clear the confetti canvas on unmount.
  useEffect(() => {
    alive.current = true;
    const pending = timers.current;
    return () => {
      alive.current = false;
      pending.forEach(clearTimeout);
      pending.length = 0;
      lib.current?.reset();
    };
  }, []);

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
