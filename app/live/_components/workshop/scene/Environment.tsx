"use client";

import { Sparkles } from "@react-three/drei";
import { BULB_WARM, PALETTE, TREE_POSITION } from "./layout";
import { useSceneRuntime } from "./runtime";
import { useEnvAssets } from "./env/assets";
import { Prop } from "../models/WorkshopProps";
import { Floor } from "./env/Floor";
import { Gifts } from "./env/Gifts";
import { Stations } from "./env/Stations";
import { StringLights } from "./env/StringLights";
import { Tree } from "./env/Tree";

export interface EnvironmentProps {
  /** Fewer props/lights for weaker GPUs. */
  lowDetail?: boolean;
}

/** Kenney holiday props fill the empty floor edges; the play area in the middle stays clear. */
function PropsFill({ lowDetail }: { lowDetail: boolean }) {
  return (
    <group>
      {/* Front left: a snowman greeting at the edge of the frame. */}
      <Prop name="snowman" position={[-7.2, 0, 3.6]} rotation={[0, 0.5, 0]} scale={0.85} />
      {/* Front right: bench with a sled leaning nearby. */}
      <Prop name="bench" position={[8.0, 0, -0.6]} rotation={[0, -1.2, 0]} scale={0.8} />
      <Prop name="sled" position={[-8.2, 0, 1.2]} rotation={[0, 1.9, 0]} scale={0.8} />
      {lowDetail ? null : (
        <>
          {/* Back corners: nutcracker guard and a reindeer watching the workshop. */}
          <Prop name="nutcracker" position={[-7.6, 0, -3.4]} rotation={[0, 0.9, 0]} scale={0.8} />
          <Prop name="reindeer" position={[7.8, 0, -3.2]} rotation={[0, -2.1, 0]} scale={0.75} />
          {/* Loose presents and candy canes near the tree and the till. */}
          <Prop name="presentACube" position={[-3.2, 0, 3.4]} rotation={[0, 0.4, 0]} scale={0.7} />
          <Prop name="presentBRound" position={[4.6, 0, 3.6]} rotation={[0, -0.5, 0]} scale={0.7} />
          <Prop name="candyCane" position={[-6.2, 0, 1.6]} rotation={[0, 0.3, 0]} scale={0.7} />
          <Prop name="candyCane" position={[6.9, 0, 0.6]} rotation={[0, -0.6, 0]} scale={0.7} />
          <Prop name="snowPile" position={[-4.4, 0, 4.2]} scale={0.9} />
          <Prop name="snowPile" position={[3.4, 0, 4.4]} rotation={[0, 1.2, 0]} scale={0.8} />
          <Prop name="lantern" position={[-6.8, 0, 2.5]} rotation={[0, 0.6, 0]} scale={0.75} />
        </>
      )}
    </group>
  );
}

/**
 * Light intensities are tuned for fiber's default ACES tone mapping so up-facing snow lands
 * just brighter than the paper background and fog.
 */
const HEMI_INTENSITY = 2.6;
const KEY_INTENSITY = 2.8;

/** Snowy floor, station props, tree, gifts, string lights, sparkles and the scene lighting. */
export function Environment({ lowDetail = false }: EnvironmentProps) {
  const assets = useEnvAssets();
  const { reducedMotion } = useSceneRuntime();
  const speed = reducedMotion ? 0 : 0.35;
  const [tx, , tz] = TREE_POSITION;

  return (
    <group>
      {/* Warm fill: cream sky over a peach-bounced floor, an amber key and a soft red rim from behind. */}
      <hemisphereLight args={["#fff4e6", "#f3d2b4", HEMI_INTENSITY]} />
      <directionalLight
        position={[-4, 9, 6]}
        intensity={KEY_INTENSITY}
        color="#ffd29a"
        castShadow={!lowDetail}
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-10}
        shadow-camera-right={10}
        shadow-camera-top={10}
        shadow-camera-bottom={-6}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[3, 5, -9]} intensity={1.1} color={PALETTE.red} />

      <Floor assets={assets} lowDetail={lowDetail} />
      <Stations assets={assets} />
      <Tree assets={assets} />
      <Gifts assets={assets} />
      <StringLights assets={assets} />
      <PropsFill lowDetail={lowDetail} />

      <Sparkles
        position={[tx, 1.9, tz]}
        scale={[2.8, 3.2, 2.8]}
        count={lowDetail ? 16 : 36}
        size={2.4}
        speed={speed}
        opacity={0.9}
        color={BULB_WARM}
        noise={0.6}
      />
      <Sparkles
        position={[0.2, 3.1, -2.6]}
        scale={[12.5, 2.2, 3.6]}
        count={lowDetail ? 18 : 44}
        size={1.8}
        speed={speed * 0.8}
        opacity={0.8}
        color={PALETTE.snow}
        noise={0.4}
      />
    </group>
  );
}
