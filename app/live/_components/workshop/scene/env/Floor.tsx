"use client";

import { useEffect, useMemo } from "react";
import { ContactShadows } from "@react-three/drei";
import { PlaneGeometry } from "three";
import { PALETTE } from "../layout";
import type { EnvAssets } from "./assets";
import { InstancedParts, type Part } from "./InstancedParts";
import { createRng, smoothstep } from "./random";

/** The floor runs far past the frame so its edges dissolve into the paper fog. */
const FLOOR_SIZE: [number, number] = [56, 36];
const FLOOR_CENTER_Z = -8;
/** Inside this rect the floor stays at or just below y = 0 so bots and contact shadows sit cleanly. */
const PLAY_X = 7.8;
const PLAY_BACK_Z = -5.8;

function buildFloor(segments: [number, number]): PlaneGeometry {
  const geometry = new PlaneGeometry(FLOOR_SIZE[0], FLOOR_SIZE[1], segments[0], segments[1]);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, 0, FLOOR_CENTER_Z);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const outside = Math.hypot(Math.max(0, Math.abs(x) - PLAY_X), Math.max(0, PLAY_BACK_Z - z));
    const edge = smoothstep(0, 3.5, outside);
    const lumps = 0.5 + 0.5 * Math.sin(x * 0.55 + Math.cos(z * 0.4) * 1.7) * Math.cos(z * 0.6 - x * 0.2);
    const drift = edge * (0.3 + 1.1 * lumps);
    // Shallow dips only, so nothing pokes through the contact shadow plane.
    const ripple = -0.025 * (0.5 + 0.5 * Math.sin(x * 1.3 + z * 0.7) * Math.sin(z * 1.1 - x * 0.4)) * (1 - edge);
    position.setY(i, drift + ripple);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Soft snow bank behind the back row of lights and along both sides. */
const MOUNDS: Part[] = (() => {
  const rng = createRng(11);
  const parts: Part[] = [];
  for (let x = -9.5; x <= 9.5; x += 1.5 + rng() * 0.6) {
    parts.push({
      position: [x, -0.05, -6.6 - rng() * 0.8],
      scale: [1.1 + rng() * 1.0, 0.45 + rng() * 0.45, 0.8 + rng() * 0.5]
    });
  }
  for (const side of [-1, 1]) {
    for (let z = -5.2; z <= 1.5; z += 1.6 + rng() * 0.6) {
      parts.push({
        position: [side * (8.9 + rng() * 0.6), -0.05, z],
        scale: [0.8 + rng() * 0.5, 0.35 + rng() * 0.35, 1.0 + rng() * 0.7]
      });
    }
  }
  return parts;
})();

const PLANK_LINES: Part[] = (() => {
  const parts: Part[] = [];
  for (let z = -5.2; z <= 4.8; z += 0.72) {
    parts.push({ position: [0, 0.018, z], scale: [15.8, 0.008, 0.018] });
  }
  return parts;
})();

export function Floor({ assets, lowDetail }: { assets: EnvAssets; lowDetail: boolean }) {
  const geometry = useMemo(() => buildFloor(lowDetail ? [70, 45] : [140, 90]), [lowDetail]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <group>
      <mesh geometry={geometry} material={assets.materials.floor} />
      <InstancedParts geometry={assets.geometries.box} material={assets.materials.floorLine} parts={PLANK_LINES} />
      {/* A warm oval rug anchors the play area and removes the empty-floor read. */}
      <mesh position={[-0.15, 0.012, 0.55]} scale={[3.85, 1, 2.1]} material={assets.materials.redDeep} receiveShadow>
        <cylinderGeometry args={[1, 1, 0.014, 72]} />
      </mesh>
      <mesh position={[-0.15, 0.03, 0.55]} scale={[3.68, 1, 1.96]} material={assets.materials.wall} receiveShadow>
        <cylinderGeometry args={[1, 1, 0.014, 72]} />
      </mesh>
      <InstancedParts geometry={assets.geometries.mound} material={assets.materials.floor} parts={MOUNDS} />
      <ContactShadows
        position={[0, 0.01, -0.6]}
        scale={[15.5, 10.5]}
        resolution={lowDetail ? 256 : 512}
        opacity={0.35}
        blur={2.5}
        far={4}
        color={PALETTE.ink}
      />
    </group>
  );
}
