"use client";

import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import type { SceneBeat, SceneSnapshot } from "../../../../_lib/beats";
import { STATIONS, type Vec3 } from "../layout";
import { useSceneRuntime } from "../runtime";
import { arcPoint, capCount, clamp01, clampDelta, easeInOutCubic, easeOutBack, hash01, stackOffset } from "./motion";
import { GEO, MAT, Tag, useBeatTimer } from "./shared";
import styles from "./beats.module.css";

/**
 * Matchmaker's hat: a top hat on the pedestal. On a draw beat, blank folded slips pop out one by one,
 * flip and settle into a sealed stack. Only the count is shown; names never appear here.
 */

const MAX_SLIPS = 12;
const station = STATIONS.matchmaker.position;
const TOP = 1.0;
const HAT: Vec3 = [station[0], TOP, station[2]];
const CROWN_H = 0.5;
const STACK: Vec3 = [station[0] + 0.45, TOP, station[2] + 0.08];
const STEP = 0.018;
const RISE_S = 0.35;
const DRIFT_S = 0.6;
const SLIP_S = RISE_S + DRIFT_S;
const WINDOW_S = 2.6;
const WOBBLE_S = 0.8;

export interface HatDrawProps {
  beat: SceneBeat | null;
  snapshot: SceneSnapshot;
}

export function HatDraw({ beat, snapshot }: HatDrawProps) {
  const runtime = useSceneRuntime();
  const n = capCount(snapshot.drawCount, MAX_SLIPS);
  const pairs = capCount(snapshot.drawCount, Number.MAX_SAFE_INTEGER);
  const drawing = beat?.kind === "draw";
  const timer = useBeatTimer(beat?.id);
  const hat = useRef<Group>(null);

  // Slips present on first mount rest in the stack; later ones pop, staggered to fit the beat.
  const [initial] = useState(n);
  const [prev, setPrev] = useState({ n, batchStart: n });
  if (prev.n !== n) setPrev({ n, batchStart: Math.min(prev.n, n) });
  const fresh = Math.max(0, n - prev.batchStart);
  const stagger = fresh > 1 ? Math.min(0.35, (WINDOW_S - SLIP_S) / (fresh - 1)) : 0;
  const wobble = drawing && fresh === 0;

  useFrame(() => {
    const g = hat.current;
    if (!g) return;
    const t = timer.current;
    // Gentle wobble when a draw beat adds no slips; exactly upright at rest.
    g.rotation.z = wobble && !runtime.reducedMotion && t < WOBBLE_S ? Math.sin(t * 14) * 0.05 * (1 - t / WOBBLE_S) : 0;
  });

  return (
    <group>
      <group ref={hat} position={HAT}>
        <mesh geometry={GEO.puck} material={MAT.ink} position={[0, 0.015, 0]} scale={[0.34, 0.03, 0.34]} />
        <mesh geometry={GEO.cylinder} material={MAT.ink} position={[0, 0.03 + CROWN_H / 2, 0]} scale={[0.22, CROWN_H, 0.22]} />
        <mesh geometry={GEO.cylinder} material={MAT.red} position={[0, 0.03 + 0.06, 0]} scale={[0.225, 0.08, 0.225]} />
        {/* Dark opening so slips read as coming out of the hat. */}
        <mesh geometry={GEO.puck} material={MAT.redDeep} position={[0, 0.03 + CROWN_H + 0.001, 0]} scale={[0.195, 0.002, 0.195]} />
      </group>
      {Array.from({ length: n }, (_, i) => (
        <Slip key={i} index={i} pop={i >= initial} delay={Math.max(0, i - prev.batchStart) * stagger} />
      ))}
      {pairs > 0 && (
        <Tag position={[HAT[0], 2.0, HAT[2]]}>
          <div className={styles.tag}>
            <span className={styles.tagTitle}>
              <span className={styles.count}>{pairs}</span> {pairs === 1 ? "pair drawn." : "pairs drawn."}
            </span>
            <span className={styles.tagSub}>Names stay hidden.</span>
          </div>
        </Tag>
      )}
    </group>
  );
}

/** A blank folded paper slip with a small seal. No text, ever. */
function Slip({ index, pop, delay }: { index: number; pop: boolean; delay: number }) {
  const runtime = useSceneRuntime();
  const root = useRef<Group>(null);
  const age = useRef(pop && !runtime.reducedMotion ? -delay : SLIP_S);
  const point = useRef<Vec3>([0, 0, 0]);
  const off = stackOffset(index, STEP);
  const rest: Vec3 = [STACK[0] + off[0], STACK[1] + off[1] + 0.012, STACK[2] + off[2]];
  const yaw = (hash01(index + 3) - 0.5) * 0.3;
  const mouth: Vec3 = [HAT[0], HAT[1] + 0.03 + CROWN_H - 0.05, HAT[2]];
  const peak: Vec3 = [HAT[0], HAT[1] + CROWN_H + 0.55, HAT[2]];

  useFrame((_, rawDelta) => {
    const g = root.current;
    if (!g || age.current >= SLIP_S) return;
    age.current += clampDelta(rawDelta);
    const t = age.current;
    if (t < 0) {
      g.visible = false;
      return;
    }
    g.visible = true;
    if (t < RISE_S) {
      // Pop up out of the crown with overshoot.
      const k = easeOutBack(t / RISE_S, 2);
      g.position.set(mouth[0], mouth[1] + (peak[1] - mouth[1]) * k, mouth[2]);
      g.rotation.set(-Math.PI, 0, 0);
      g.scale.setScalar(clamp01(0.4 + k));
      return;
    }
    if (t < SLIP_S) {
      // Flip over while drifting along an arc to the stack.
      const k = easeInOutCubic((t - RISE_S) / DRIFT_S);
      const p = arcPoint(peak, rest, 0.25, k, point.current);
      g.position.set(p[0], p[1], p[2]);
      g.rotation.set(-Math.PI * (1 - k), yaw * k, 0);
      g.scale.setScalar(1);
      return;
    }
    // Snap to rest.
    g.position.set(rest[0], rest[1], rest[2]);
    g.rotation.set(0, yaw, 0);
    g.scale.setScalar(1);
  });

  return (
    <group ref={root} position={rest} rotation={[0, yaw, 0]} visible={!pop || runtime.reducedMotion}>
      <mesh geometry={GEO.box} material={MAT.snow} position={[0, 0, -0.024]} rotation={[0.22, 0, 0]} scale={[0.16, 0.004, 0.05]} />
      <mesh geometry={GEO.box} material={MAT.snow} position={[0, 0, 0.024]} rotation={[-0.22, 0, 0]} scale={[0.16, 0.004, 0.05]} />
      <mesh geometry={GEO.puck} material={MAT.redDeep} position={[0, 0.008, 0]} scale={[0.014, 0.004, 0.014]} />
    </group>
  );
}
