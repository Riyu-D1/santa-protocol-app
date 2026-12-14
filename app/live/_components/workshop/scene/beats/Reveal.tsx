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
 * chunk), then one completion gift-tag by the tree. Pairs never render here or anywhere on the
 * board: matches go out in private Santa DMs, so the tag only says the exchange is complete.
 */

const COLORS = ["#c8102e", "#ffffff", "#8e0b20", "#e4e1dd"];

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

  // Replaying the reveal temporarily removes the reveal beat without unmounting this component.
  // Re-arm the one-shot guard while the cast walks back out, so the replay gets its own burst.
  useEffect(() => {
    if (!revealBeat && !snapshot.revealed) fired.current = false;
  }, [revealBeat, snapshot.revealed]);

  // Fire once per mounted reveal, synced with the elves reaching the tree: Cast dispatches
  // "workshop-celebrate" when the celebration starts. If that moment never comes (the beat
  // already played), a fallback timer fires instead so the moment never passes silently.
  useEffect(() => {
    if (fired.current || runtime.reducedMotion) return;
    if (!revealBeat && !revealedOnMount) return;
    fired.current = true;
    let burstDone = false;
    const burst = () => {
      if (burstDone || !alive.current || !lib.current) return;
      burstDone = true;
      const confetti = lib.current;
      const base = { colors: COLORS, disableForReducedMotion: true, ticks: 220, scalar: 0.9 };
      void confetti({ ...base, particleCount: 70, spread: 55, angle: 60, origin: { x: 0.1, y: 0.7 } });
      void confetti({ ...base, particleCount: 70, spread: 55, angle: 120, origin: { x: 0.9, y: 0.7 } });
      timers.current.push(
        setTimeout(() => {
          if (alive.current) void confetti({ ...base, particleCount: 90, spread: 80, origin: { x: 0.5, y: 0.55 } });
        }, 180)
      );
      // Snow-white flutter once the elves reach the tree, then one last red cheer.
      timers.current.push(
        setTimeout(() => {
          if (!alive.current) return;
          void confetti({ ...base, colors: ["#ffffff", "#f4f2ef", "#e4e1dd"], particleCount: 130, spread: 100, origin: { x: 0.5, y: 0.4 }, scalar: 0.7, gravity: 0.7, ticks: 300 });
        }, 1400)
      );
      timers.current.push(
        setTimeout(() => {
          if (!alive.current) return;
          void confetti({ ...base, particleCount: 60, spread: 70, angle: 60, origin: { x: 0.15, y: 0.75 } });
          void confetti({ ...base, particleCount: 60, spread: 70, angle: 120, origin: { x: 0.85, y: 0.75 } });
        }, 2100)
      );
    };
    const onCelebrate = () => burst();
    window.addEventListener("workshop-celebrate", onCelebrate);
    // Fallback: fire anyway if the celebrate cue never arrives within a few seconds.
    timers.current.push(setTimeout(burst, 4500));
    void import("canvas-confetti").then((mod) => {
      if (!alive.current) return;
      lib.current = mod.default;
    });
    return () => {
      window.removeEventListener("workshop-celebrate", onCelebrate);
      timers.current.forEach(clearTimeout);
      timers.current.length = 0;
    };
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

  if (!snapshot.revealed) return null;

  return (
    <group>
      {/* Warm practicals switch on with the completion moment: the tree becomes the stage light. */}
      <pointLight position={[TREE_POSITION[0], 2.2, TREE_POSITION[2] + 0.35]} intensity={2.8} distance={7} color="#ffdca8" />
      <spotLight
        position={[TREE_POSITION[0], 4.8, TREE_POSITION[2] + 2.2]}
        target-position={[TREE_POSITION[0], 0.7, TREE_POSITION[2]]}
        intensity={2.2}
        angle={0.55}
        penumbra={0.85}
        distance={9}
        color="#fff0c9"
      />
      <Tag priority position={[TREE_POSITION[0], 3.0, TREE_POSITION[2] + 1.0]}>
        <div className={styles.giftTag}>
          <span className={styles.tagTitle}>Gift exchange complete</span>
          <span className={styles.tagSub}>Matches were sent privately.</span>
          <span className={styles.tagSub}>No pairs are shown on this board.</span>
        </div>
      </Tag>
    </group>
  );
}
