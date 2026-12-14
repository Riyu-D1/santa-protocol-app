import { useEffect, useMemo } from "react";
import {
  BoxGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  LineBasicMaterial,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Material
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { BULB_WARM, PALETTE } from "../layout";

/** Shared matte materials. Instanced parts use `tint` (white) and set per-instance colours. */
export interface EnvMaterials {
  snow: MeshStandardMaterial;
  floor: MeshStandardMaterial;
  floorLine: MeshStandardMaterial;
  pine: MeshStandardMaterial;
  wall: MeshStandardMaterial;
  glass: MeshStandardMaterial;
  line: MeshStandardMaterial;
  red: MeshStandardMaterial;
  redDeep: MeshStandardMaterial;
  ink: MeshStandardMaterial;
  tint: MeshStandardMaterial;
  gloss: MeshStandardMaterial;
  lamp: MeshStandardMaterial;
  star: MeshStandardMaterial;
  bulb: MeshBasicMaterial;
  wire: LineBasicMaterial;
}

/** Unit geometries shared by every instanced part. */
export interface EnvGeometries {
  roundedBox: BufferGeometry;
  box: BufferGeometry;
  cylinder: BufferGeometry;
  sphere: BufferGeometry;
  mound: BufferGeometry;
  torus: BufferGeometry;
}

export interface EnvAssets {
  materials: EnvMaterials;
  geometries: EnvGeometries;
}

const matte = (color: string, roughness = 0.85) => new MeshStandardMaterial({ color, roughness, metalness: 0 });

function createAssets(): EnvAssets {
  return {
    materials: {
      snow: matte(PALETTE.snow, 0.92),
      floor: matte("#eadfcd", 0.96),
      floorLine: matte("#d4c4b1", 0.95),
      pine: matte("#2f6b4f", 0.88),
      wall: matte("#eee4d6", 0.92),
      glass: new MeshStandardMaterial({ color: "#dcecf0", roughness: 0.35, metalness: 0, emissive: "#f7fbff", emissiveIntensity: 0.12 }),
      line: matte(PALETTE.line, 0.9),
      red: matte(PALETTE.red, 0.75),
      redDeep: matte(PALETTE.redDeep, 0.8),
      ink: matte(PALETTE.ink, 0.7),
      tint: matte(PALETTE.snow, 0.8),
      gloss: new MeshStandardMaterial({ color: PALETTE.snow, roughness: 0.7, metalness: 0 }),
      lamp: new MeshStandardMaterial({ color: BULB_WARM, emissive: BULB_WARM, emissiveIntensity: 1.4, roughness: 0.6 }),
      star: new MeshStandardMaterial({
        color: PALETTE.red,
        emissive: PALETTE.red,
        emissiveIntensity: 0.35,
        roughness: 0.5
      }),
      bulb: new MeshBasicMaterial({ color: PALETTE.snow, toneMapped: false }),
      wire: new LineBasicMaterial({ color: PALETTE.ink, transparent: true, opacity: 0.45 })
    },
    geometries: {
      roundedBox: new RoundedBoxGeometry(1, 1, 1, 2, 0.12),
      box: new BoxGeometry(1, 1, 1),
      cylinder: new CylinderGeometry(1, 1, 1, 18),
      sphere: new SphereGeometry(1, 16, 12),
      mound: new IcosahedronGeometry(1, 3),
      torus: new TorusGeometry(1, 0.32, 8, 18)
    }
  };
}

/** Creates the shared assets once per mount and disposes them on unmount. */
export function useEnvAssets(): EnvAssets {
  const assets = useMemo(() => createAssets(), []);
  useEffect(
    () => () => {
      const materials: Material[] = Object.values(assets.materials);
      for (const material of materials) material.dispose();
      for (const geometry of Object.values(assets.geometries)) geometry.dispose();
    },
    [assets]
  );
  return assets;
}
