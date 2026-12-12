"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Object3D, type InstancedMesh } from "three";
import { BULB_WARM, PALETTE, TREE_POSITION, type Vec3 } from "../layout";
import { useSceneRuntime } from "../runtime";
import type { EnvAssets } from "./assets";
import { InstancedParts, type Part } from "./InstancedParts";
import { createRng } from "./random";
import { TREE_TIERS } from "./Tree";

/** Candy-striped poles along the back that carry the strands. */
const POLE_X = [-7.2, -2.4, 2.4, 7.2];
const POLE_Z = -4.9;
const POLE_HEIGHT = 4.6;
const BULB_RADIUS = 0.055;
const BULB_SPACING = 0.34;

type Strand = Vec3[];

/** Sagging strand between two hooks, sampled densely (parabola is close enough to a catenary). */
function sag(a: Vec3, b: Vec3, drop: number, samples = 24): Strand {
  const points: Strand = [];
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    points.push([
      a[0] + (b[0] - a[0]) * u,
      a[1] + (b[1] - a[1]) * u - drop * 4 * u * (1 - u),
      a[2] + (b[2] - a[2]) * u
    ]);
  }
  return points;
}

/** Swagged garland ring around one tree tier, drooping between nine pins. */
function treeRing(radius: number, y: number, phase: number): Strand {
  const [tx, , tz] = TREE_POSITION;
  const points: Strand = [];
  const samples = 72;
  for (let i = 0; i <= samples; i++) {
    const a = phase + (i / samples) * Math.PI * 2;
    const droop = 0.07 * Math.abs(Math.sin(a * 4.5));
    points.push([tx + Math.cos(a) * radius, y - droop, tz + Math.sin(a) * radius]);
  }
  return points;
}

function buildStrands(): Strand[] {
  const strands: Strand[] = [];
  for (let i = 0; i < POLE_X.length - 1; i++) {
    const a: Vec3 = [POLE_X[i], POLE_HEIGHT - 0.12, POLE_Z];
    const b: Vec3 = [POLE_X[i + 1], POLE_HEIGHT - 0.12, POLE_Z];
    strands.push(sag(a, b, 0.65));
    strands.push(sag([a[0], a[1] - 0.35, a[2] + 0.06], [b[0], b[1] - 0.35, b[2] + 0.06], 0.6));
  }
  TREE_TIERS.forEach((tier, index) => {
    const t = index === TREE_TIERS.length - 1 ? 0.35 : 0.21;
    strands.push(treeRing(tier.radius * (1 - t) + 0.04, tier.base + tier.height * t, index * 0.7));
  });
  return strands;
}

/** Places bulbs at even arc-length spacing along each strand. */
function bulbsAlong(strands: Strand[]): Vec3[] {
  const bulbs: Vec3[] = [];
  for (const strand of strands) {
    let carry = BULB_SPACING / 2;
    for (let i = 1; i < strand.length; i++) {
      const [ax, ay, az] = strand[i - 1];
      const [bx, by, bz] = strand[i];
      const length = Math.hypot(bx - ax, by - ay, bz - az);
      let s = carry;
      while (s < length) {
        const u = s / length;
        bulbs.push([ax + (bx - ax) * u, ay + (by - ay) * u - BULB_RADIUS * 0.6, az + (bz - az) * u]);
        s += BULB_SPACING;
      }
      carry = s - length;
    }
  }
  return bulbs;
}

const STRANDS = buildStrands();
const BULBS = bulbsAlong(STRANDS);
const BULB_COLORS = [BULB_WARM, PALETTE.red, PALETTE.snow, PALETTE.red];

const POLES: Part[] = POLE_X.map((x) => ({
  position: [x, POLE_HEIGHT / 2, POLE_Z],
  scale: [0.07, POLE_HEIGHT, 0.07]
}));
const POLE_BANDS: Part[] = POLE_X.flatMap((x) => {
  const bands: Part[] = [];
  for (let y = 0.25; y < POLE_HEIGHT - 0.1; y += 0.32) {
    bands.push({ position: [x, y, POLE_Z], scale: [0.074, 0.09, 0.074], rotation: [0.32, 0, 0.2] });
  }
  return bands;
});
const POLE_TOPS: Part[] = POLE_X.map((x) => ({
  position: [x, POLE_HEIGHT + 0.05, POLE_Z],
  scale: [0.12, 0.12, 0.12]
}));

export function StringLights({ assets }: { assets: EnvAssets }) {
  const { materials: m, geometries: g } = assets;
  const runtime = useSceneRuntime();
  const bulbs = useRef<InstancedMesh>(null);

  const wires = useMemo(() => {
    const positions: number[] = [];
    for (const strand of STRANDS) {
      for (let i = 1; i < strand.length; i++) positions.push(...strand[i - 1], ...strand[i]);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    return geometry;
  }, []);
  useEffect(() => () => wires.dispose(), [wires]);

  // Per-bulb twinkle phase and rate, seeded for stability.
  const twinkle = useMemo(() => {
    const rng = createRng(3);
    return BULBS.map(() => ({ phase: rng() * Math.PI * 2, rate: 1.2 + rng() * 2.2 }));
  }, []);

  useLayoutEffect(() => {
    const mesh = bulbs.current;
    if (!mesh) return;
    const dummy = new Object3D();
    const color = new Color();
    BULBS.forEach((p, i) => {
      dummy.position.set(...p);
      dummy.scale.setScalar(BULB_RADIUS);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.set(BULB_COLORS[i % BULB_COLORS.length]));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor?.setUsage(DynamicDrawUsage);
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, []);

  const base = useMemo(() => BULBS.map((_, i) => new Color(BULB_COLORS[i % BULB_COLORS.length])), []);
  const scratch = useMemo(() => new Color(), []);

  useFrame((state) => {
    const mesh = bulbs.current;
    if (!mesh || runtime.reducedMotion) return;
    const t = state.clock.elapsedTime;
    for (let i = 0; i < base.length; i++) {
      const { phase, rate } = twinkle[i];
      const pulse = 0.5 + 0.5 * Math.sin(t * rate + phase);
      mesh.setColorAt(i, scratch.copy(base[i]).multiplyScalar(0.72 + 0.38 * pulse * pulse));
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return (
    <group>
      <InstancedParts geometry={g.cylinder} material={m.snow} parts={POLES} />
      <InstancedParts geometry={g.cylinder} material={m.red} parts={POLE_BANDS} />
      <InstancedParts geometry={g.sphere} material={m.red} parts={POLE_TOPS} />
      <lineSegments geometry={wires} material={m.wire} />
      <instancedMesh ref={bulbs} args={[g.sphere, m.bulb, BULBS.length]} />
    </group>
  );
}
