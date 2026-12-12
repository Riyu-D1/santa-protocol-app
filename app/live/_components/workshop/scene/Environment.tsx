"use client";

import { Sparkles } from "@react-three/drei";
import { BULB_WARM, PALETTE, TREE_POSITION } from "./layout";
import { useSceneRuntime } from "./runtime";
import { useEnvAssets } from "./env/assets";
import { Floor } from "./env/Floor";
import { Gifts } from "./env/Gifts";
import { Stations } from "./env/Stations";
import { StringLights } from "./env/StringLights";
import { Tree } from "./env/Tree";

export interface EnvironmentProps {
  /** Fewer props/lights for weaker GPUs. */
  lowDetail?: boolean;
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
      <directionalLight position={[-4, 9, 6]} intensity={KEY_INTENSITY} color="#ffd29a" />
      <directionalLight position={[3, 5, -9]} intensity={1.1} color={PALETTE.red} />

      <Floor assets={assets} lowDetail={lowDetail} />
      <Stations assets={assets} />
      <Tree assets={assets} />
      <Gifts assets={assets} />
      <StringLights assets={assets} />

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
