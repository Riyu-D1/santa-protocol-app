"use client";

import { RoundedBox } from "@react-three/drei";
import type { Material } from "three";
import { PALETTE, STATIONS, type Vec3 } from "../layout";
import { Prop } from "../../models/WorkshopProps";
import type { EnvAssets } from "./assets";
import { InstancedParts, type Part } from "./InstancedParts";

/**
 * The five stations, built from the Kenney workshop-props.glb furniture library with only small
 * primitive accents (papers, awning stripes). Each group sits at its STATIONS position and faces
 * +Z, where the bot stands at the workSpot. Prop bboxes are corner-anchored, so each Prop gets an
 * offset that centres it on the group origin; heights here are mirrored in layout.ts SURFACES.
 */
export const DESK_TOP = 1.02;
export const BOOTH_COUNTER_TOP = 1.09;
export const SHELF_TOP = 2.32;
export const HAT_TABLE_TOP = 0.9;
export const TILL_TOP = 1.09;

/** Bookcase shelf heights (local y) that gifts stand on, matched to the bookcase prop. */
export const SHELF_BOARDS = [0.12, 0.85, 1.58];
export const SHELF_INNER_HALF_WIDTH = 1.35;

function SantaDesk() {
  return (
    <group position={STATIONS.santa.position}>
      {/* desk: native .72w x .6h x .39d, anchored at the left-front corner */}
      <Prop name="desk" scale={1.7} position={[-0.61, 0, 0.33]} />
      <Prop name="chairDesk" scale={1.5} position={[-0.28, 0, -0.72]} rotation={[0, Math.PI, 0]} />
      {/* laptop, lamp and a small stack of books on the desktop */}
      <Prop name="laptop" scale={7} position={[-0.1, DESK_TOP, 0.02]} rotation={[0, 0.15, 0]} />
      <Prop name="lamp" scale={1.9} position={[-0.62, DESK_TOP, -0.05]} rotation={[0, 0.5, 0]} />
      <Prop name="books" scale={2.2} position={[0.5, DESK_TOP, 0.05]} rotation={[0, -0.3, 0]} />
    </group>
  );
}

/** Red/white striped awning kept as a small primitive accent above the prop-built counter. */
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
    stripes.push({ position: [x, 2.0, 0.35], scale: [w, 0.035, 0.5], rotation: [AWNING_TILT, 0, 0], color });
    scallops.push({ position: [x, 1.86, 0.56], scale: [w / 2, 0.09, 0.02], color });
  }
  return { stripes, scallops };
})();

function InterviewBooth({ assets }: { assets: EnvAssets }) {
  const { materials: m, geometries: g } = assets;
  return (
    <group position={STATIONS.interviewer.position}>
      {/* two posts carry the awning; the counter+screen+phone are the prop-built interview setup */}
      <RoundedBox args={[0.08, 2.0, 0.08]} radius={0.02} position={[-1.05, 1.0, 0.15]} material={m.redDeep} />
      <RoundedBox args={[0.08, 2.0, 0.08]} radius={0.02} position={[1.05, 1.0, 0.15]} material={m.redDeep} />
      <Prop name="counter" scale={2.6} position={[-1.12, 0, 0.45]} />
      <Prop name="counter" scale={2.6} position={[0.0, 0, 0.45]} />
      {/* primitive cores/top make the hollow counter frames read as solid furniture */}
      <RoundedBox args={[2.24, 0.92, 0.5]} radius={0.03} position={[0, 0.46, 0.28]} material={m.snow} />
      <RoundedBox args={[2.32, 0.07, 0.6]} radius={0.025} position={[0, BOOTH_COUNTER_TOP, 0.28]} material={m.redDeep} />
      <Prop name="screen" scale={2.0} position={[-0.32, BOOTH_COUNTER_TOP + 0.04, 0.1]} rotation={[0, 0.25, 0]} />
      <Prop name="phone" scale={3.2} position={[0.55, BOOTH_COUNTER_TOP + 0.04, 0.3]} rotation={[0, -0.4, 0]} />
      <InstancedParts geometry={g.roundedBox} material={m.tint} parts={AWNING.stripes} />
      <InstancedParts geometry={g.sphere} material={m.tint} parts={AWNING.scallops} />
    </group>
  );
}

function GiftShelf() {
  return (
    <group position={STATIONS.giftscout.position}>
      {/* a run of three bookcases forms the gift shelf, dressed with books and spare presents */}
      <Prop name="bookcase" scale={2.65} position={[-1.32, 0, 0.3]} />
      <Prop name="bookcase" scale={2.65} position={[-0.28, 0, 0.3]} />
      <Prop name="bookcase" scale={2.65} position={[0.76, 0, 0.3]} />
      <Prop name="books" scale={2.4} position={[-1.1, 0.85, -0.05]} rotation={[0, 0.2, 0]} />
      <Prop name="books" scale={2.4} position={[0.95, 1.58, -0.05]} rotation={[0, -0.3, 0]} />
      <Prop name="presentARect" scale={0.9} position={[1.15, 0.85, 0]} rotation={[0, 0.4, 0]} />
    </group>
  );
}

function HatTable() {
  return (
    <group position={STATIONS.matchmaker.position}>
      {/* desk as the draw table; the library topHat is giant at scale 1, scaled to a table hat */}
      <Prop name="desk" scale={1.5} position={[-0.54, 0, 0.29]} />
      <Prop name="topHat" scale={0.22} position={[0, HAT_TABLE_TOP + 0.22, 0]} />
      <Prop name="presentBRound" scale={0.8} position={[0.55, HAT_TABLE_TOP, 0.1]} rotation={[0, 0.5, 0]} />
    </group>
  );
}

function TreasurerTill({ assets }: { assets: EnvAssets }) {
  const { materials: m } = assets;
  return (
    <group position={STATIONS.treasurer.position}>
      <Prop name="counter" scale={2.6} position={[-1.12, 0, 0.42]} />
      <Prop name="counter" scale={2.6} position={[0.0, 0, 0.42]} />
      <RoundedBox args={[2.24, 0.92, 0.5]} radius={0.03} position={[0, 0.46, 0.25]} material={m.snow} />
      <RoundedBox args={[2.32, 0.07, 0.6]} radius={0.025} position={[0, TILL_TOP, 0.25]} material={m.redDeep} />
      {/* the register: radio as the chunky till machine, cabinet archive behind, crates beside */}
      <Prop name="radio" scale={2.2} position={[0.15, TILL_TOP + 0.04, 0.1]} rotation={[0, -0.15, 0]} />
      <Prop name="cabinet" scale={1.3} position={[0.55, 0, -0.85]} rotation={[0, Math.PI, 0]} />
      <Prop name="box" scale={2.2} position={[-0.95, 0, -0.3]} rotation={[0, 0.4, 0]} />
      <Prop name="box" scale={1.8} position={[-0.9, 0.6, -0.32]} rotation={[0, -0.25, 0]} />
    </group>
  );
}

export function Stations({ assets }: { assets: EnvAssets }) {
  return (
    <group>
      <SantaDesk />
      <InterviewBooth assets={assets} />
      <GiftShelf />
      <HatTable />
      <TreasurerTill assets={assets} />
    </group>
  );
}
