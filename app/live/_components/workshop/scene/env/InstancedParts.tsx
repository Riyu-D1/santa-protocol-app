"use client";

import { useLayoutEffect, useRef } from "react";
import { Color, Object3D, type BufferGeometry, type InstancedMesh, type Material } from "three";
import type { Vec3 } from "../layout";

/** One static instance: transform plus optional colour (multiplies the material colour). */
export interface Part {
  position: Vec3;
  scale: Vec3;
  rotation?: Vec3;
  color?: string;
}

export interface InstancedPartsProps {
  geometry: BufferGeometry;
  material: Material;
  /** Must be referentially stable (module constant or memoised). */
  parts: readonly Part[];
}

/** Draws many static copies of one geometry in a single draw call. */
export function InstancedParts({ geometry, material, parts }: InstancedPartsProps) {
  const ref = useRef<InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new Object3D();
    const color = new Color();
    const tinted = parts.some((part) => part.color !== undefined);
    parts.forEach((part, i) => {
      dummy.position.set(...part.position);
      dummy.rotation.set(...(part.rotation ?? [0, 0, 0]));
      dummy.scale.set(...part.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (tinted) mesh.setColorAt(i, color.set(part.color ?? "#ffffff"));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [parts]);

  return <instancedMesh ref={ref} args={[geometry, material, parts.length]} />;
}
