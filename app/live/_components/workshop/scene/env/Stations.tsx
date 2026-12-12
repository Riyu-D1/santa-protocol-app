"use client";

import { RoundedBox } from "@react-three/drei";
import type { Material } from "three";
import { PALETTE, STATIONS, type Vec3 } from "../layout";
import type { EnvAssets } from "./assets";
import { InstancedParts, type Part } from "./InstancedParts";

/**
 * The five station props. Each group sits at its STATIONS position and faces +Z, where the bot
 * stands at the workSpot. Top heights here are mirrored in layout.ts SURFACES.
 */
export const DESK_TOP = 0.85;
export const BOOTH_TOP = 2.3;
export const SHELF_TOP = 2.6;
export const PEDESTAL_TOP = 1.0;
export const TILL_TOP = 1.0;

/** Shelf board tops (local y) that gifts stand on. */
export const SHELF_BOARDS = [0.15, 0.95, 1.75];
export const SHELF_INNER_HALF_WIDTH = 1.15;

interface BlockProps {
  size: Vec3;
  position: Vec3;
  material: Material;
  rotation?: Vec3;
  radius?: number;
}

function Block({ size, position, material, rotation, radius }: BlockProps) {
  const r = Math.min(radius ?? 0.04, Math.min(...size) / 2 - 0.001);
  return <RoundedBox args={size} radius={r} smoothness={3} position={position} rotation={rotation} material={material} />;
}

const DESK_DRAWERS: Part[] = [-0.68, 0.68].flatMap((x) =>
  [0.2, 0.43, 0.66].map((y): Part => ({ position: [x, y, 0.455], scale: [0.45, 0.19, 0.03], color: PALETTE.red }))
);
const DESK_KNOBS: Part[] = DESK_DRAWERS.map((d) => ({
  position: [d.position[0], d.position[1], 0.48],
  scale: [0.028, 0.028, 0.02],
  color: PALETTE.snow
}));
const DESK_PAPERS: Part[] = [
  { position: [-0.32, DESK_TOP + 0.004, 0.16], scale: [0.3, 0.008, 0.4], rotation: [0, 0.18, 0] },
  { position: [-0.22, DESK_TOP + 0.012, 0.12], scale: [0.3, 0.008, 0.4], rotation: [0, -0.22, 0] },
  { position: [-0.72, DESK_TOP + 0.004, 0.22], scale: [0.26, 0.008, 0.34], rotation: [0, 0.4, 0] }
];

function SantaDesk({ assets }: { assets: EnvAssets }) {
  const { materials: m, geometries: g } = assets;
  return (
    <group position={STATIONS.santa.position}>
      <Block size={[2.0, 0.08, 1.0]} position={[0, DESK_TOP - 0.04, 0]} material={m.redDeep} />
      <Block size={[0.56, 0.77, 0.9]} position={[-0.68, 0.385, 0]} material={m.redDeep} />
      <Block size={[0.56, 0.77, 0.9]} position={[0.68, 0.385, 0]} material={m.redDeep} />
      <Block size={[0.8, 0.55, 0.04]} position={[0, 0.5, -0.4]} material={m.redDeep} radius={0.015} />
      <InstancedParts geometry={g.roundedBox} material={m.tint} parts={DESK_DRAWERS} />
      <InstancedParts geometry={g.sphere} material={m.tint} parts={DESK_KNOBS} />
      <InstancedParts geometry={g.box} material={m.snow} parts={DESK_PAPERS} />
      {/* Rolled list and desk lamp on the free left side. */}
      <mesh position={[-0.35, DESK_TOP + 0.04, -0.28]} rotation={[0, 0.25, Math.PI / 2]} material={m.snow}>
        <cylinderGeometry args={[0.04, 0.04, 0.5, 16]} />
      </mesh>
      <group position={[-0.78, DESK_TOP, -0.3]}>
        <mesh position={[0, 0.02, 0]} material={m.ink}>
          <cylinderGeometry args={[0.11, 0.13, 0.04, 24]} />
        </mesh>
        <mesh position={[0, 0.24, 0]} material={m.ink}>
          <cylinderGeometry args={[0.016, 0.016, 0.42, 8]} />
        </mesh>
        <mesh position={[0.05, 0.47, 0.06]} rotation={[0.5, 0, -0.25]} material={m.ink}>
          <cylinderGeometry args={[0.05, 0.15, 0.16, 24, 1, true]} />
        </mesh>
        <mesh position={[0.07, 0.41, 0.1]} scale={0.05} geometry={g.sphere} material={m.lamp} />
      </group>
    </group>
  );
}

/** Red/white striped awning: stripes plus a scalloped hem, two instanced draw calls. */
const AWNING_STRIPES = 7;
const AWNING_WIDTH = 1.92;
const AWNING_TILT = 0.58;
const AWNING: { stripes: Part[]; scallops: Part[] } = (() => {
  const stripes: Part[] = [];
  const scallops: Part[] = [];
  const w = AWNING_WIDTH / AWNING_STRIPES;
  for (let i = 0; i < AWNING_STRIPES; i++) {
    const x = -AWNING_WIDTH / 2 + w * (i + 0.5);
    const color = i % 2 === 0 ? PALETTE.red : PALETTE.snow;
    stripes.push({ position: [x, 2.0, 0.8], scale: [w, 0.035, 0.5], rotation: [AWNING_TILT, 0, 0], color });
    scallops.push({ position: [x, 1.86, 1.01], scale: [w / 2, 0.09, 0.02], color });
  }
  return { stripes, scallops };
})();

function InterviewBooth({ assets }: { assets: EnvAssets }) {
  const { materials: m, geometries: g } = assets;
  return (
    <group position={STATIONS.interviewer.position}>
      <Block size={[1.96, 0.08, 1.32]} position={[0, 0.04, 0]} material={m.line} />
      <Block size={[1.8, 2.2, 0.08]} position={[0, 1.1, -0.56]} material={m.snow} />
      <Block size={[0.08, 2.2, 1.12]} position={[-0.86, 1.1, 0]} material={m.snow} />
      <Block size={[0.08, 2.2, 1.12]} position={[0.86, 1.1, 0]} material={m.snow} />
      <Block size={[1.94, 0.1, 1.26]} position={[0, BOOTH_TOP - 0.05, 0]} material={m.redDeep} />
      <Block size={[1.64, 0.3, 0.05]} position={[0, 2.02, 0.54]} material={m.ink} radius={0.02} />
      {/* Counter where the interviewer leans in. */}
      <Block size={[1.64, 0.98, 0.3]} position={[0, 0.49, 0.42]} material={m.snow} />
      <Block size={[1.76, 0.06, 0.42]} position={[0, 1.01, 0.44]} material={m.redDeep} radius={0.025} />
      <Block size={[1.5, 0.05, 0.02]} position={[0, 0.78, 0.575]} material={m.red} radius={0.009} />
      <InstancedParts geometry={g.roundedBox} material={m.tint} parts={AWNING.stripes} />
      <InstancedParts geometry={g.sphere} material={m.tint} parts={AWNING.scallops} />
    </group>
  );
}

function GiftShelf({ assets }: { assets: EnvAssets }) {
  const { materials: m } = assets;
  return (
    <group position={STATIONS.giftscout.position}>
      <Block size={[0.1, SHELF_TOP - 0.1, 0.7]} position={[-1.25, (SHELF_TOP - 0.1) / 2, 0]} material={m.redDeep} />
      <Block size={[0.1, SHELF_TOP - 0.1, 0.7]} position={[1.25, (SHELF_TOP - 0.1) / 2, 0]} material={m.redDeep} />
      <Block size={[2.6, 0.1, 0.7]} position={[0, SHELF_TOP - 0.05, 0]} material={m.redDeep} />
      <Block size={[2.42, SHELF_TOP - 0.1, 0.04]} position={[0, (SHELF_TOP - 0.1) / 2, -0.32]} material={m.line} radius={0.015} />
      <Block size={[2.4, 0.09, 0.6]} position={[0, 0.045, 0]} material={m.ink} radius={0.03} />
      {SHELF_BOARDS.map((top) => (
        <Block key={top} size={[2.42, 0.06, 0.64]} position={[0, top - 0.03, 0.01]} material={m.snow} radius={0.025} />
      ))}
    </group>
  );
}

function HatPedestal({ assets }: { assets: EnvAssets }) {
  const { materials: m } = assets;
  return (
    <group position={STATIONS.matchmaker.position}>
      <mesh position={[0, 0.04, 0]} material={m.ink}>
        <cylinderGeometry args={[0.46, 0.5, 0.08, 40]} />
      </mesh>
      <mesh position={[0, 0.5, 0]} material={m.redDeep}>
        <cylinderGeometry args={[0.15, 0.22, 0.84, 32]} />
      </mesh>
      <mesh position={[0, PEDESTAL_TOP - 0.04, 0]} material={m.snow}>
        <cylinderGeometry args={[0.6, 0.6, 0.08, 48]} />
      </mesh>
      <mesh position={[0, PEDESTAL_TOP - 0.05, 0]} rotation={[Math.PI / 2, 0, 0]} material={m.red}>
        <torusGeometry args={[0.6, 0.03, 10, 64]} />
      </mesh>
    </group>
  );
}

/** Register sits back-right on the till so the left of the top stays clear for stamp tickets. */
function TreasurerTill({ assets }: { assets: EnvAssets }) {
  const { materials: m } = assets;
  return (
    <group position={STATIONS.treasurer.position}>
      <Block size={[1.3, 0.08, 0.8]} position={[0, 0.04, 0]} material={m.ink} radius={0.03} />
      <Block size={[1.36, 0.86, 0.86]} position={[0, 0.51, 0]} material={m.redDeep} />
      <Block size={[1.1, 0.5, 0.02]} position={[0, 0.52, 0.435]} material={m.red} radius={0.008} />
      <Block size={[1.44, 0.06, 0.94]} position={[0, TILL_TOP - 0.03, 0]} material={m.snow} radius={0.025} />
      <group position={[0.36, TILL_TOP, -0.18]}>
        <Block size={[0.5, 0.2, 0.4]} position={[0, 0.1, 0]} material={m.ink} />
        <Block size={[0.44, 0.04, 0.22]} position={[0, 0.23, 0.06]} rotation={[0.35, 0, 0]} material={m.line} radius={0.015} />
        <Block size={[0.46, 0.05, 0.02]} position={[0, 0.07, 0.2]} material={m.red} radius={0.008} />
        <Block size={[0.18, 0.2, 0.08]} position={[0, 0.32, -0.12]} material={m.ink} radius={0.02} />
        <Block size={[0.14, 0.08, 0.01]} position={[0, 0.36, -0.077]} material={m.snow} radius={0.004} />
      </group>
    </group>
  );
}

export function Stations({ assets }: { assets: EnvAssets }) {
  return (
    <group>
      <SantaDesk assets={assets} />
      <InterviewBooth assets={assets} />
      <GiftShelf assets={assets} />
      <HatPedestal assets={assets} />
      <TreasurerTill assets={assets} />
    </group>
  );
}
