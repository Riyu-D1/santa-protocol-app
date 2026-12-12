"use client";

import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Color, DoubleSide, Vector3, type Group, type Mesh, type MeshBasicMaterial, type MeshStandardMaterial } from "three";
import type { SceneBeat, SceneSnapshot } from "../../../../_lib/beats";
import { PALETTE, STATIONS, type Vec3 } from "../layout";
import { useSceneRuntime } from "../runtime";
import { capCount, clamp01, clampDelta, damp, easeOutBack } from "./motion";
import { GEO, MAT, useBeatTimer } from "./shared";

/**
 * Gift Scout scan: a translucent red cone from the Gift Scout's head sweeps the shelf during a
 * search beat, and the found gift boxes (count only) glow briefly as it passes.
 */

const shelf = STATIONS.giftscout.position;
/** Just in front of the shelf boards (front edge at +0.33), so found boxes never clip the stock. */
const SHELF_Z = shelf[2] + 0.45;
const MAX_BOXES = 8;
const BOX = 0.18;
const BEAM_OPACITY = 0.2;
const LINE_OPACITY = 0.35;
const POP_S = 0.4;
/** Fixed slots across three shelf rows, x relative to the shelf centre. */
const SLOTS: [number, number][] = [
  [-0.8, 0.75],
  [0.1, 0.75],
  [0.85, 0.75],
  [-0.45, 1.45],
  [0.5, 1.45],
  [-0.9, 2.15],
  [0.0, 2.15],
  [0.8, 2.15]
];
const GLOW = new Color(PALETTE.red);

export interface ScanBeamProps {
  beat: SceneBeat | null;
  snapshot: SceneSnapshot;
}

export function ScanBeam({ beat, snapshot }: ScanBeamProps) {
  const runtime = useSceneRuntime();
  const scanning = beat?.kind === "search";
  const timer = useBeatTimer(beat?.id);
  const n = capCount(snapshot.searchCount, MAX_BOXES);
  const [initial] = useState(n);

  const beamRoot = useRef<Group>(null);
  const beamMat = useRef<MeshBasicMaterial>(null);
  const line = useRef<Mesh>(null);
  const lineMat = useRef<MeshBasicMaterial>(null);
  const level = useRef(0);
  const head = useRef(new Vector3());
  const target = useRef(new Vector3());

  useFrame((_, rawDelta) => {
    const root = beamRoot.current;
    if (!root || !beamMat.current || !lineMat.current || !line.current) return;
    const still = runtime.reducedMotion;
    level.current = still ? (scanning ? 1 : 0) : damp(level.current, scanning ? 1 : 0, 6, rawDelta);
    const visible = level.current > 0;
    root.visible = visible;
    line.current.visible = visible && !still;
    if (!visible) return;

    const t = timer.current;
    const bot = runtime.bots.giftscout;
    head.current.set(bot.x, bot.y + 1.0, bot.z);
    const y = still ? 1.5 : 1.5 + 0.9 * Math.sin(t * 2.2);
    const x = still ? shelf[0] : shelf[0] + 0.6 * Math.sin(t * 0.9);
    target.current.set(x, y, SHELF_Z);

    // Group +Z looks at the target; the cone below spans z 0..1, so scale z by the distance.
    root.position.copy(head.current);
    root.lookAt(target.current);
    root.scale.set(1, 1, Math.max(0.1, head.current.distanceTo(target.current)));
    beamMat.current.opacity = BEAM_OPACITY * level.current * (still ? 0.6 : 1);

    line.current.position.set(shelf[0], y, SHELF_Z + 0.01);
    lineMat.current.opacity = LINE_OPACITY * level.current;
  });

  return (
    <group>
      <group ref={beamRoot} visible={false}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0.5]} renderOrder={3}>
          <coneGeometry args={[0.45, 1, 32, 1, true]} />
          <meshBasicMaterial ref={beamMat} color={PALETTE.red} transparent opacity={0} depthWrite={false} side={DoubleSide} />
        </mesh>
      </group>
      <mesh ref={line} visible={false} renderOrder={3}>
        <planeGeometry args={[2.4, 0.035]} />
        <meshBasicMaterial ref={lineMat} color={PALETTE.red} transparent opacity={0} depthWrite={false} />
      </mesh>
      {Array.from({ length: n }, (_, i) => (
        <FoundBox key={i} index={i} pop={i >= initial} scanning={scanning} timer={timer} />
      ))}
    </group>
  );
}

interface FoundBoxProps {
  index: number;
  pop: boolean;
  scanning: boolean;
  timer: { current: number };
}

/** A found gift on the shelf. Pops in when new, glows once per search beat, staggered by index. */
function FoundBox({ index, pop, scanning, timer }: FoundBoxProps) {
  const runtime = useSceneRuntime();
  const root = useRef<Group>(null);
  const body = useRef<MeshStandardMaterial>(null);
  const age = useRef(pop && !runtime.reducedMotion ? 0 : POP_S);
  const slot = SLOTS[index] ?? SLOTS[0];
  const position: Vec3 = [shelf[0] + slot[0], slot[1] + BOX / 2, SHELF_Z];

  useFrame((_, rawDelta) => {
    const g = root.current;
    const m = body.current;
    if (!g || !m) return;
    if (age.current < POP_S) {
      age.current += clampDelta(rawDelta);
      g.scale.setScalar(easeOutBack(age.current / POP_S, 2));
    }
    // Pulse is sin over a 0.5s window, exactly 0 outside it, so emissive rests at 0.
    const w = scanning && !runtime.reducedMotion ? clamp01((timer.current - 0.3 - index * 0.3) / 0.5) : 0;
    m.emissiveIntensity = w > 0 && w < 1 ? Math.sin(w * Math.PI) * 0.9 : 0;
  });

  return (
    <group ref={root} position={position} scale={pop && !runtime.reducedMotion ? 0 : 1}>
      <mesh geometry={GEO.box} scale={BOX}>
        <meshStandardMaterial ref={body} color={PALETTE.snow} emissive={GLOW} emissiveIntensity={0} roughness={0.8} metalness={0} />
      </mesh>
      <mesh geometry={GEO.box} material={MAT.red} scale={[BOX * 0.22, BOX * 1.02, BOX * 1.02]} />
      <mesh geometry={GEO.box} material={MAT.red} scale={[BOX * 1.02, BOX * 1.02, BOX * 0.22]} />
    </group>
  );
}
