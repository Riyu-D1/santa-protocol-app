"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Sparkles } from "@react-three/drei";
import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
  type Points,
  ShaderMaterial
} from "three";
import { useSceneRuntime } from "./runtime";

/** Warm backdrop palette: paper overhead, soft peach and amber at the horizon. */
export const SKY_TOP = "#f4f2ef";
export const SKY_HORIZON = "#f6d9bd";
export const SKY_GLOW = "#f2b98a";
const PINE = "#1f4d3a";
const SNOW = "#ffffff";

const skyVertex = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const skyFragment = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uGlow;
  varying vec3 vWorld;
  void main() {
    float h = normalize(vWorld - cameraPosition).y;
    float up = smoothstep(-0.05, 0.45, h);
    vec3 colour = mix(uHorizon, uTop, up);
    float glow = exp(-pow(max(h + 0.02, 0.0) * 9.0, 2.0));
    colour = mix(colour, uGlow, glow * 0.45);
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** A large back-faced sphere with a vertical warm gradient, drawn behind everything. */
function Sky() {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uTop: { value: new Color(SKY_TOP) },
          uHorizon: { value: new Color(SKY_HORIZON) },
          uGlow: { value: new Color(SKY_GLOW) }
        },
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        side: BackSide,
        depthWrite: false,
        fog: false
      }),
    []
  );
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh material={material} renderOrder={-1} frustumCulled={false}>
      <sphereGeometry args={[60, 32, 16]} />
    </mesh>
  );
}

/** Deterministic pseudo-random so the backdrop is the same on every load. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Two instanced meshes: deep green pine cones and their snow caps, in a ring behind the scene. */
function DistantPines() {
  const { pines, caps } = useMemo(() => {
    const rand = seeded(11);
    const pineGeo = new ConeGeometry(1, 1, 7);
    const capGeo = new ConeGeometry(1, 1, 7);
    const pineMat = new MeshStandardMaterial({ color: PINE, roughness: 0.95 });
    const capMat = new MeshStandardMaterial({ color: SNOW, roughness: 0.9 });
    const count = 34;
    const pineMesh = new InstancedMesh(pineGeo, pineMat, count);
    const capMesh = new InstancedMesh(capGeo, capMat, count);
    const dummy = new Object3D();
    for (let i = 0; i < count; i += 1) {
      const t = i / (count - 1);
      const x = -26 + t * 52 + (rand() - 0.5) * 2.5;
      const z = -15 - rand() * 9 - Math.abs(x) * 0.12;
      const h = 3.2 + rand() * 3.4;
      const r = h * (0.28 + rand() * 0.06);
      dummy.position.set(x, h / 2 - 0.2, z);
      dummy.scale.set(r, h, r);
      dummy.updateMatrix();
      pineMesh.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, h - 0.2 - h * 0.17, z);
      dummy.scale.set(r * 0.36, h * 0.34, r * 0.36);
      dummy.updateMatrix();
      capMesh.setMatrixAt(i, dummy.matrix);
    }
    return { pines: pineMesh, caps: capMesh };
  }, []);
  useEffect(
    () => () => {
      for (const mesh of [pines, caps]) {
        mesh.geometry.dispose();
        (mesh.material as MeshStandardMaterial).dispose();
      }
    },
    [pines, caps]
  );
  return (
    <group>
      <primitive object={pines} />
      <primitive object={caps} />
    </group>
  );
}

const FAR_FLAKES = 260;

/** Slow snowfall far behind the workshop. Static under reduced motion. */
function DistantSnow() {
  const runtime = useSceneRuntime();
  const ref = useRef<Points>(null);
  const geometry = useMemo(() => {
    const rand = seeded(29);
    const positions = new Float32Array(FAR_FLAKES * 3);
    for (let i = 0; i < FAR_FLAKES; i += 1) {
      positions[i * 3] = (rand() - 0.5) * 60;
      positions[i * 3 + 1] = rand() * 16;
      positions[i * 3 + 2] = -12 - rand() * 14;
    }
    const next = new BufferGeometry();
    next.setAttribute("position", new BufferAttribute(positions, 3));
    return next;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((state, rawDelta) => {
    if (runtime.reducedMotion || !ref.current) return;
    const delta = Math.min(rawDelta, 0.05);
    const attribute = ref.current.geometry.getAttribute("position") as BufferAttribute;
    const values = attribute.array as Float32Array;
    const t = state.clock.elapsedTime;
    for (let i = 0; i < FAR_FLAKES; i += 1) {
      const y = i * 3 + 1;
      values[y] = (values[y] ?? 0) - delta * (0.35 + (i % 7) * 0.05);
      values[i * 3] = (values[i * 3] ?? 0) + Math.sin(t * 0.4 + i) * delta * 0.15;
      if ((values[y] ?? 0) < -0.5) values[y] = 16;
    }
    attribute.needsUpdate = true;
  });

  return (
    <points ref={ref} geometry={geometry} frustumCulled={false}>
      <pointsMaterial color={SNOW} size={0.09} sizeAttenuation transparent opacity={0.8} depthWrite={false} />
    </points>
  );
}

/**
 * Warm Christmas backdrop: gradient sky, distant snowy pines, faint bokeh fairy lights and slow
 * distant snow. Cheap: one shader sphere, two instanced meshes, one Points and one Sparkles.
 */
export function Backdrop() {
  const runtime = useSceneRuntime();
  return (
    <group>
      <Sky />
      <DistantPines />
      <DistantSnow />
      <Sparkles
        count={70}
        scale={[48, 9, 6]}
        position={[0, 6, -18]}
        size={14}
        color="#ffcf8f"
        opacity={0.35}
        speed={runtime.reducedMotion ? 0 : 0.15}
        noise={0.4}
      />
      <Sparkles
        count={24}
        scale={[40, 6, 4]}
        position={[0, 4, -16]}
        size={18}
        color="#e8475f"
        opacity={0.22}
        speed={runtime.reducedMotion ? 0 : 0.12}
        noise={0.3}
      />
    </group>
  );
}
