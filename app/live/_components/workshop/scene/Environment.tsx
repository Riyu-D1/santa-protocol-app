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
import { WorkshopShell } from "./env/WorkshopShell";

export interface EnvironmentProps {
  /** Fewer props/lights for weaker GPUs. */
  lowDetail?: boolean;
}

/** A few intentional dressing pieces at the edges; the centre stays clear for the cast. */
function PropsFill({ lowDetail }: { lowDetail: boolean }) {
  return (
    <group>
      <Prop name="lantern" position={[-7.25, 0, 2.45]} rotation={[0, 0.6, 0]} scale={0.75} />
      <Prop name="presentACube" position={[-3.2, 0, 3.35]} rotation={[0, 0.4, 0]} scale={0.7} />
      <Prop name="presentBRound" position={[4.6, 0, 3.35]} rotation={[0, -0.5, 0]} scale={0.7} />
      {lowDetail ? null : (
        <>
          <Prop name="nutcracker" position={[-7.75, 0, -2.7]} rotation={[0, 0.9, 0]} scale={0.8} />
          <Prop name="sled" position={[7.65, 0, -2.45]} rotation={[0, -1.35, 0]} scale={0.78} />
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
      <WorkshopShell assets={assets} />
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
