"use client";

import { PALETTE, STATIONS, TREE_POSITION, TREE_RADIUS, type Vec3 } from "../layout";
import type { EnvAssets } from "./assets";
import { InstancedParts, type Part } from "./InstancedParts";
import { createRng } from "./random";
import { SHELF_BOARDS, SHELF_INNER_HALF_WIDTH } from "./Stations";

/** A wrapped box. position is the centre of its base on whatever it stands on. */
interface Gift {
  base: Vec3;
  size: Vec3;
  yaw: number;
  wrap: string;
  ribbon: string;
}

const WRAPS: [string, string][] = [
  [PALETTE.red, PALETTE.snow],
  [PALETTE.snow, PALETTE.red],
  [PALETTE.ink, PALETTE.snow],
  [PALETTE.redDeep, PALETTE.snow],
  [PALETTE.snow, PALETTE.ink],
  [PALETTE.ink, PALETTE.red]
];

function shelfGifts(rng: () => number): Gift[] {
  const [sx, , sz] = STATIONS.giftscout.position;
  const gifts: Gift[] = [];
  let n = 0;
  for (const board of SHELF_BOARDS) {
    let x = -SHELF_INNER_HALF_WIDTH + 0.04;
    while (true) {
      const w = 0.26 + rng() * 0.16;
      if (x + w > SHELF_INNER_HALF_WIDTH - 0.02) break;
      const [wrap, ribbon] = WRAPS[n++ % WRAPS.length];
      gifts.push({
        base: [sx + x + w / 2, board, sz + (rng() - 0.5) * 0.12],
        size: [w, 0.22 + rng() * 0.32, 0.26 + rng() * 0.14],
        yaw: (rng() - 0.5) * 0.35,
        wrap,
        ribbon
      });
      x += w + 0.05 + rng() * 0.08;
    }
  }
  return gifts;
}

/** Gifts ringed under the tree, kept inside TREE_RADIUS so bots route around them. */
function treeGifts(rng: () => number): Gift[] {
  const [tx, , tz] = TREE_POSITION;
  const gifts: Gift[] = [];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + 0.3 + (rng() - 0.5) * 0.3;
    const w = 0.24 + rng() * 0.14;
    const d = 0.22 + rng() * 0.12;
    const reach = Math.hypot(w, d) / 2;
    const dist = Math.min(0.72 + rng() * 0.22, TREE_RADIUS - reach - 0.04);
    const [wrap, ribbon] = WRAPS[(i * 5) % WRAPS.length];
    gifts.push({
      base: [tx + Math.cos(angle) * dist, 0.02, tz + Math.sin(angle) * dist],
      size: [w, 0.18 + rng() * 0.12, d],
      yaw: angle + (rng() - 0.5) * 0.6,
      wrap,
      ribbon
    });
  }
  return gifts;
}

interface GiftParts {
  bodies: Part[];
  ribbons: Part[];
  bows: Part[];
}

function toParts(gifts: Gift[]): GiftParts {
  const parts: GiftParts = { bodies: [], ribbons: [], bows: [] };
  for (const { base, size, yaw, wrap, ribbon } of gifts) {
    const [w, h, d] = size;
    const centre: Vec3 = [base[0], base[1] + h / 2, base[2]];
    const band = Math.min(w, d) * 0.18;
    const rotation: Vec3 = [0, yaw, 0];
    parts.bodies.push({ position: centre, scale: size, rotation, color: wrap });
    parts.ribbons.push({ position: centre, scale: [w + 0.012, h + 0.012, band], rotation, color: ribbon });
    parts.ribbons.push({ position: centre, scale: [band, h + 0.012, d + 0.012], rotation, color: ribbon });
    const loop = Math.min(w, d) * 0.2;
    for (const side of [-1, 1]) {
      const offset = side * loop * 0.75;
      parts.bows.push({
        position: [base[0] + Math.cos(yaw) * offset, base[1] + h + loop * 0.55, base[2] - Math.sin(yaw) * offset],
        scale: [loop, loop, loop * 0.7],
        rotation: [0, yaw, side * -0.65],
        color: ribbon
      });
    }
  }
  return parts;
}

const GIFT_PARTS: GiftParts = (() => {
  const rng = createRng(24);
  return toParts([...shelfGifts(rng), ...treeGifts(rng)]);
})();

/** Every gift in the scene in three instanced draw calls: boxes, ribbons, bows. */
export function Gifts({ assets }: { assets: EnvAssets }) {
  const { materials: m, geometries: g } = assets;
  return (
    <group>
      <InstancedParts geometry={g.roundedBox} material={m.tint} parts={GIFT_PARTS.bodies} />
      <InstancedParts geometry={g.box} material={m.tint} parts={GIFT_PARTS.ribbons} />
      <InstancedParts geometry={g.torus} material={m.tint} parts={GIFT_PARTS.bows} />
    </group>
  );
}
