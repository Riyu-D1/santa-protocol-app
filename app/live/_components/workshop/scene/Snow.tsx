"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { DynamicDrawUsage, IcosahedronGeometry, MeshStandardMaterial, SphereGeometry, type InstancedMesh } from "three";
import { PALETTE } from "./layout";
import { useSceneRuntime } from "./runtime";
import { CAP_COUNT, SnowSim } from "./env/snowSim";

export interface SnowProps {
  /** Number of instanced flakes. */
  count?: number;
}

/**
 * Flakes render on this layer only, so drei ContactShadows (whose camera sees layer 0) does not
 * speckle the floor with flake shadows. Snow enables the layer on the default camera.
 */
export const SNOW_LAYER = 1;

const MAX_DELTA = 0.05;

/**
 * Reactive instanced snowfall. Flakes drift with a base wind plus runtime.gust (which this
 * component decays), part around the cursor, and rest briefly on the floor and SURFACES, whose
 * thin snow caps thicken with each gust.
 */
export function Snow({ count = 900 }: SnowProps) {
  const runtime = useSceneRuntime();
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const flakes = useRef<InstancedMesh>(null);
  const caps = useRef<InstancedMesh>(null);
  const hovering = useRef(false);

  const sim = useMemo(() => new SnowSim(count), [count]);
  const assets = useMemo(
    () => ({
      flake: new IcosahedronGeometry(1, 0),
      dome: new SphereGeometry(1, 32, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      flakeMaterial: new MeshStandardMaterial({
        color: PALETTE.snow,
        emissive: PALETTE.snow,
        emissiveIntensity: 0.25,
        roughness: 1,
        transparent: true,
        opacity: 0.9
      }),
      capMaterial: new MeshStandardMaterial({ color: PALETTE.snow, roughness: 1 })
    }),
    []
  );
  useEffect(
    () => () => {
      assets.flake.dispose();
      assets.dome.dispose();
      assets.flakeMaterial.dispose();
      assets.capMaterial.dispose();
    },
    [assets]
  );

  useEffect(() => {
    camera.layers.enable(SNOW_LAYER);
  }, [camera]);

  // The cursor counts as active only while it is over the canvas.
  useEffect(() => {
    const el = gl.domElement;
    const enter = () => {
      hovering.current = true;
    };
    const leave = () => {
      hovering.current = false;
    };
    el.addEventListener("pointermove", enter);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", enter);
      el.removeEventListener("pointerleave", leave);
    };
  }, [gl]);

  // Initial (and, under reduced motion, final) placement.
  useLayoutEffect(() => {
    const mesh = flakes.current;
    const capMesh = caps.current;
    if (!mesh || !capMesh) return;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    capMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.layers.set(SNOW_LAYER);
    sim.writeAllFlakes(mesh, 0);
    sim.writeCaps(capMesh);
  }, [sim]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, MAX_DELTA);
    sim.stepGust(runtime.gust, dt);

    const mesh = flakes.current;
    const capMesh = caps.current;
    if (runtime.reducedMotion || !mesh || !capMesh) return;

    sim.samplePointer(state.raycaster, state.pointer, state.camera, hovering.current, runtime.pointer);
    sim.step(mesh, dt, state.clock.elapsedTime, runtime.gust);
    if (sim.stepCaps(dt)) sim.writeCaps(capMesh);
  });

  return (
    <group>
      <instancedMesh key={count} ref={flakes} args={[assets.flake, assets.flakeMaterial, count]} frustumCulled={false} />
      <instancedMesh ref={caps} args={[assets.dome, assets.capMaterial, CAP_COUNT]} frustumCulled={false} />
    </group>
  );
}
