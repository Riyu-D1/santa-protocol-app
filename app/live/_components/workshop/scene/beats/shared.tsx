"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { Vector3 } from "three";
import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry,
  CylinderGeometry,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  AdditiveBlending,
  DoubleSide
} from "three";
import { PALETTE, type Vec3 } from "../layout";
import { useSceneRuntime } from "../runtime";
import { clampDelta } from "./motion";

/**
 * Shared pieces for every beat visual: one Html wrapper (always portalled into runtime.overlay,
 * never interactive) and module-level geometries/materials reused across instances.
 * Shared materials are static; anything that animates opacity/emissive owns its own material.
 */

export interface TagProps {
  position: Vec3;
  children: ReactNode;
  /** Html transform mode (reads like a surface). Default is a camera-facing billboard. */
  transform?: boolean;
  distanceFactor?: number;
  center?: boolean;
  rotation?: Vec3;
}

export function Tag({ position, children, transform = false, distanceFactor, center = true, rotation }: TagProps) {
  const runtime = useSceneRuntime();
  const card = useRef<HTMLDivElement>(null);
  const projected = useRef(new Vector3());
  // Clamp the readable card into the viewport safe area: the anchor stays world-accurate, the card
  // slides inward by however many pixels its own half-width (plus padding) would overflow the edge.
  useFrame((state) => {
    const el = card.current;
    if (!el) return;
    projected.current.set(position[0], position[1], position[2]).project(state.camera);
    const halfPx = el.offsetWidth / 2 + 12;
    const halfNdc = halfPx / (state.size.width / 2);
    if (halfNdc >= 1) {
      el.style.transform = "";
      return;
    }
    const over = Math.abs(projected.current.x) + halfNdc - 1;
    if (over > 0) {
      const shiftPx = -Math.sign(projected.current.x) * over * (state.size.width / 2);
      el.style.transform = `translateX(${shiftPx.toFixed(1)}px)`;
    } else {
      el.style.transform = "";
    }
  });
  return (
    <Html
      // drei types portal as RefObject<HTMLElement>; the overlay ref is null only before mount.
      portal={runtime.overlay as RefObject<HTMLElement>}
      position={position}
      rotation={rotation}
      transform={transform}
      distanceFactor={distanceFactor}
      center={center}
      pointerEvents="none"
      zIndexRange={[20, 0]}
      style={{ pointerEvents: "none" }}
    >
      <div ref={card}>{children}</div>
    </Html>
  );
}

/** Matte toy look: high roughness, no metalness. */
function matte(color: string, roughness = 0.75): MeshStandardMaterial {
  return new MeshStandardMaterial({ color, roughness, metalness: 0 });
}

export const MAT = {
  paper: matte(PALETTE.paper),
  snow: matte(PALETTE.snow, 0.85),
  red: matte(PALETTE.red, 0.6),
  redDeep: matte(PALETTE.redDeep, 0.65),
  ink: matte(PALETTE.ink, 0.55),
  line: matte(PALETTE.line, 0.8),
  /** Additive red light for beams and glows. */
  beam: new MeshBasicMaterial({
    color: PALETTE.red,
    transparent: true,
    opacity: 0.18,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide
  })
} as const;

export const GEO = {
  box: new BoxGeometry(1, 1, 1),
  sphere: new SphereGeometry(1, 24, 16),
  sphereLow: new SphereGeometry(1, 10, 8),
  cylinder: new CylinderGeometry(1, 1, 1, 32),
  /** Rounded-ish puck for bases and stamps. */
  puck: new CylinderGeometry(1, 1, 1, 24)
} as const;

/**
 * Seconds since `key` last changed (e.g. the current beat id), advanced in useFrame with a clamped
 * delta. Read `.current` inside useFrame only.
 */
export function useBeatTimer(key: string | null | undefined): RefObject<number> {
  const elapsed = useRef(0);
  useEffect(() => {
    elapsed.current = 0;
  }, [key]);
  useFrame((_, delta) => {
    elapsed.current += clampDelta(delta);
  });
  return elapsed;
}
