"use client";

import { useEffect, useMemo } from "react";
import { ConeGeometry, ExtrudeGeometry, Shape, type BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PALETTE, TREE_POSITION } from "../layout";
import type { EnvAssets } from "./assets";
import { InstancedParts, type Part } from "./InstancedParts";
import { createRng } from "./random";

/** Stacked tiers: base radius, height and base y. Widest tier stays inside TREE_RADIUS. */
export const TREE_TIERS = [
  { radius: 1.2, height: 1.3, base: 0.5 },
  { radius: 0.98, height: 1.15, base: 1.1 },
  { radius: 0.74, height: 0.98, base: 1.7 },
  { radius: 0.48, height: 0.8, base: 2.28 }
] as const;
export const TREE_STAR_Y = 3.16;

/** White flocked tiers with a scalloped, drooping hem, merged into one geometry. */
function buildTiers(): BufferGeometry {
  const tiers = TREE_TIERS.map((tier, index) => {
    const cone = new ConeGeometry(tier.radius, tier.height, 54, 6);
    cone.translate(0, tier.height / 2, 0);
    const p = cone.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const angle = Math.atan2(z, x);
      const rim = Math.hypot(x, z) / tier.radius;
      const hem = Math.max(0, 1 - y / (tier.height * 0.3)) ** 2;
      const scallop = 0.5 + 0.5 * Math.cos(angle * 9 + index * 1.3);
      const puff = 1 + 0.045 * Math.sin(angle * 9 + index * 1.3) * (1 - y / tier.height);
      p.setXYZ(i, x * puff, y - 0.09 * scallop * hem * rim, z * puff);
    }
    cone.translate(0, tier.base, 0);
    cone.computeVertexNormals();
    return cone;
  });
  const merged = mergeGeometries(tiers) ?? tiers[0];
  for (const tier of tiers) if (tier !== merged) tier.dispose();
  return merged;
}

function buildStar(): BufferGeometry {
  const shape = new Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 0.19 : 0.08;
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const star = new ExtrudeGeometry(shape, {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.015,
    bevelSegments: 3
  });
  star.center();
  return star;
}

/** Red and ink baubles in two rings per tier, sitting just proud of the cone. */
const ORNAMENTS: Part[] = (() => {
  const rng = createRng(7);
  const colors = [PALETTE.red, PALETTE.ink, PALETTE.red, PALETTE.redDeep];
  const parts: Part[] = [];
  let n = 0;
  TREE_TIERS.forEach((tier, index) => {
    for (const t of index === TREE_TIERS.length - 1 ? [0.2, 0.5] : [0.12, 0.3]) {
      const ring = tier.radius * (1 - t);
      const count = Math.max(4, Math.round((ring * Math.PI * 2) / 0.46));
      const offset = rng() * Math.PI * 2;
      for (let i = 0; i < count; i++) {
        const angle = offset + (i / count) * Math.PI * 2;
        const size = 0.065 + rng() * 0.03;
        const r = ring + size * 0.55;
        parts.push({
          position: [Math.cos(angle) * r, tier.base + tier.height * t - size * 0.4, Math.sin(angle) * r],
          scale: [size, size, size],
          color: colors[n++ % colors.length]
        });
      }
    }
  });
  return parts;
})();

export function Tree({ assets }: { assets: EnvAssets }) {
  const { materials: m, geometries: g } = assets;
  const tiers = useMemo(() => buildTiers(), []);
  const star = useMemo(() => buildStar(), []);
  useEffect(
    () => () => {
      tiers.dispose();
      star.dispose();
    },
    [tiers, star]
  );

  return (
    <group position={TREE_POSITION} scale={0.68}>
      <mesh position={[0, 0.011, 0]} material={m.red}>
        <cylinderGeometry args={[1.05, 1.08, 0.022, 64]} />
      </mesh>
      <mesh position={[0, 0.32, 0]} material={m.redDeep}>
        <cylinderGeometry args={[0.13, 0.17, 0.62, 20]} />
      </mesh>
      <mesh geometry={tiers} material={m.snow} />
      <InstancedParts geometry={g.sphere} material={m.gloss} parts={ORNAMENTS} />
      <mesh geometry={star} material={m.star} position={[0, TREE_STAR_Y, 0]} />
    </group>
  );
}
