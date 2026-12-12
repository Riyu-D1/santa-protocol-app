"use client";

import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import type { SceneBeat, SceneSnapshot } from "../../../../_lib/beats";
import { LOBBY_CENTER, STATIONS, type Vec3 } from "../layout";
import { useSceneRuntime } from "../runtime";
import { arcPoint, capCount, clampDelta, easeInOutCubic, easeOutBack, hash01, stackOffset } from "./motion";
import { GEO, MAT, Tag } from "./shared";
import styles from "./beats.module.css";

/**
 * Wish cards: blank sealed envelopes the Interviewer collects on the booth counter.
 * Counts only. Cards carry no text, and the tag says contents stay private.
 */

const MAX_CARDS = 12;
const FLY_S = 0.8;
const SETTLE_S = 0.22;
const STAGGER_S = 0.15;
const STEP = 0.026;
const booth = STATIONS.interviewer.position;
/** Counter top (Environment: y 1.04, z +0.44), nudged right so the Interviewer does not hide the stack. */
const BASE: Vec3 = [booth[0] + 0.45, 1.04, booth[2] + 0.44];
const FROM: Vec3 = [LOBBY_CENTER[0], 1.0, LOBBY_CENTER[2]];

export interface WishCardsProps {
  beat: SceneBeat | null;
  snapshot: SceneSnapshot;
}

export function WishCards({ snapshot }: WishCardsProps) {
  const n = capCount(snapshot.wishCount, MAX_CARDS);
  const count = capCount(snapshot.wishCount, Number.MAX_SAFE_INTEGER);
  // Cards present on first mount sit at rest; later ones fly in, staggered within their batch.
  const [initial] = useState(n);
  const [prev, setPrev] = useState({ n, batchStart: n });
  if (prev.n !== n) setPrev({ n, batchStart: Math.min(prev.n, n) });

  if (count === 0) return null;
  return (
    <group>
      {Array.from({ length: n }, (_, i) => (
        <Card key={i} index={i} fly={i >= initial} delay={Math.max(0, i - prev.batchStart) * STAGGER_S} />
      ))}
      <Tag position={[BASE[0], BASE[1] + n * STEP + 0.42, BASE[2]]}>
        <div className={styles.tag}>
          <span className={styles.tagTitle}>
            <span className={styles.count}>{count}</span> {count === 1 ? "wish card" : "wish cards"}
          </span>
          <span className={styles.tagSub}>Contents stay private</span>
        </div>
      </Tag>
    </group>
  );
}

function Card({ index, fly, delay }: { index: number; fly: boolean; delay: number }) {
  const runtime = useSceneRuntime();
  const root = useRef<Group>(null);
  const off = stackOffset(index, STEP);
  const rest: Vec3 = [BASE[0] + off[0], BASE[1] + off[1] + STEP / 2, BASE[2] + off[2]];
  const yaw = (hash01(index) - 0.5) * 0.35;
  // Negative age is the stagger wait. Cards that do not fly start finished.
  const age = useRef(fly && !runtime.reducedMotion ? -delay : FLY_S + SETTLE_S);
  const point = useRef<Vec3>([0, 0, 0]);

  useFrame((_, rawDelta) => {
    const g = root.current;
    if (!g) return;
    const done = FLY_S + SETTLE_S;
    if (age.current >= done && g.userData.rested) return;
    age.current += clampDelta(rawDelta);
    const t = age.current;
    if (t < 0) {
      g.visible = false;
      return;
    }
    g.visible = true;
    if (t < FLY_S) {
      const k = easeInOutCubic(t / FLY_S);
      const p = arcPoint(FROM, rest, 1.6, k, point.current);
      g.position.set(p[0], p[1], p[2]);
      g.rotation.set(0, yaw + (1 - k) * Math.PI * 1.5, (1 - k) * 0.5);
      g.scale.set(1, 1, 1);
      return;
    }
    // Land with a small squash that springs back past rest, then snap.
    g.position.set(rest[0], rest[1], rest[2]);
    g.rotation.set(0, yaw, 0);
    const s = easeOutBack((t - FLY_S) / SETTLE_S, 2.5);
    g.scale.set(1, 0.6 + 0.4 * s, 1);
    if (t >= done) {
      g.scale.set(1, 1, 1);
      g.userData.rested = true;
    }
  });

  return (
    <group ref={root} position={rest} rotation={[0, yaw, 0]} visible={!fly || runtime.reducedMotion}>
      <mesh geometry={GEO.box} material={MAT.snow} scale={[0.34, 0.022, 0.24]} />
      {/* Envelope flap edge and wax seal. */}
      <mesh geometry={GEO.box} material={MAT.line} position={[0, 0.0115, -0.02]} scale={[0.32, 0.002, 0.012]} />
      <mesh geometry={GEO.puck} material={MAT.redDeep} position={[0, 0.014, 0.02]} scale={[0.035, 0.008, 0.035]} />
    </group>
  );
}
