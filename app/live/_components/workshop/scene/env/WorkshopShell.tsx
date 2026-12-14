"use client";

import type { EnvAssets } from "./assets";
import { InstancedParts, type Part } from "./InstancedParts";

const WALL_Z = -6.12;
const FRONT_Z = -5.98;

const BEAMS: Part[] = [
  { position: [0, 0.42, FRONT_Z], scale: [18.4, 0.16, 0.12] },
  { position: [0, 5.15, FRONT_Z], scale: [18.4, 0.18, 0.12] },
  { position: [-8.9, 2.75, FRONT_Z], scale: [0.18, 5.0, 0.12] },
  { position: [8.9, 2.75, FRONT_Z], scale: [0.18, 5.0, 0.12] },
  { position: [-4.6, 2.75, FRONT_Z], scale: [0.12, 5.0, 0.1] },
  { position: [0, 2.75, FRONT_Z], scale: [0.12, 5.0, 0.1] },
  { position: [4.6, 2.75, FRONT_Z], scale: [0.12, 5.0, 0.1] }
];

const GARLAND: Part[] = (() => {
  const parts: Part[] = [];
  for (let i = 0; i <= 86; i += 1) {
    const u = i / 86;
    const x = -8.1 + u * 16.2;
    const swag = Math.abs(Math.sin(u * Math.PI * 4));
    const y = 4.58 - swag * 0.34;
    const berry = i % 9 === 4;
    parts.push({
      position: [x, y, -5.9],
      scale: berry ? [0.075, 0.075, 0.075] : [0.12, 0.075, 0.075],
      rotation: [0, 0, u * Math.PI * 8],
      color: berry ? "#c8102e" : "#2f6b4f"
    });
  }
  return parts;
})();

function Window({ x, assets }: { x: number; assets: EnvAssets }) {
  const { materials: m } = assets;
  return (
    <group position={[x, 3.08, -5.94]}>
      <mesh material={m.glass}>
        <boxGeometry args={[2.25, 1.45, 0.035]} />
      </mesh>
      {/* Snowy ground and two small pines outside the glass. */}
      <mesh position={[0, -0.56, 0.035]} material={m.snow}>
        <boxGeometry args={[2.1, 0.28, 0.025]} />
      </mesh>
      <mesh position={[-0.52, -0.1, 0.045]} material={m.pine}>
        <coneGeometry args={[0.24, 0.72, 4]} />
      </mesh>
      <mesh position={[0.46, -0.04, 0.045]} material={m.pine}>
        <coneGeometry args={[0.28, 0.86, 4]} />
      </mesh>
      {/* Frame and mullions. */}
      <mesh position={[0, 0.76, 0.07]} material={m.redDeep}>
        <boxGeometry args={[2.45, 0.12, 0.08]} />
      </mesh>
      <mesh position={[0, -0.76, 0.07]} material={m.redDeep}>
        <boxGeometry args={[2.45, 0.12, 0.08]} />
      </mesh>
      <mesh position={[-1.18, 0, 0.07]} material={m.redDeep}>
        <boxGeometry args={[0.12, 1.6, 0.08]} />
      </mesh>
      <mesh position={[1.18, 0, 0.07]} material={m.redDeep}>
        <boxGeometry args={[0.12, 1.6, 0.08]} />
      </mesh>
      <mesh position={[0, 0, 0.075]} material={m.redDeep}>
        <boxGeometry args={[0.07, 1.46, 0.08]} />
      </mesh>
      <mesh position={[0, 0, 0.075]} material={m.redDeep}>
        <boxGeometry args={[2.26, 0.07, 0.08]} />
      </mesh>
    </group>
  );
}

/** Warm interior shell: plaster wall, cranberry beams, snowy windows and a garland. */
export function WorkshopShell({ assets }: { assets: EnvAssets }) {
  const { materials: m, geometries: g } = assets;
  return (
    <group>
      <mesh position={[0, 2.65, WALL_Z]} material={m.wall} receiveShadow>
        <boxGeometry args={[18.6, 5.3, 0.16]} />
      </mesh>
      {/* Shallow side returns make the set feel enclosed without closing the stage in. */}
      <mesh position={[-9.25, 2.2, -3.4]} rotation={[0, 0.24, 0]} material={m.wall} receiveShadow>
        <boxGeometry args={[0.14, 4.4, 5.4]} />
      </mesh>
      <mesh position={[9.25, 2.2, -3.4]} rotation={[0, -0.24, 0]} material={m.wall} receiveShadow>
        <boxGeometry args={[0.14, 4.4, 5.4]} />
      </mesh>
      <InstancedParts geometry={g.box} material={m.redDeep} parts={BEAMS} />
      <Window x={-5.7} assets={assets} />
      <Window x={5.7} assets={assets} />
      <InstancedParts geometry={g.sphere} material={m.tint} parts={GARLAND} />
    </group>
  );
}
