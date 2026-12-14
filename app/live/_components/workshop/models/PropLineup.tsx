"use client";

import { Suspense } from "react";
import { Canvas } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import { PROP_NAMES, type PropName } from "./assets";
import { Prop } from "./WorkshopProps";

/** Dev-only lineup: every library prop in a labelled grid, for placement/scale checks. */
export function PropLineup() {
  const cols = 8;
  return (
    <div style={{ position: "fixed", inset: 0, background: "#f4f2ef" }}>
      <Canvas camera={{ position: [0, 4, 13], fov: 45 }}>
        <color attach="background" args={["#f4f2ef"]} />
        <ambientLight intensity={1.1} />
        <directionalLight position={[6, 12, 8]} intensity={1.6} />
        <Suspense fallback={null}>
          {PROP_NAMES.map((name: PropName, index) => {
            const x = (index % cols) * 3 - (cols - 1) * 1.5;
            const z = Math.floor(index / cols) * 3 - 3;
            return (
              <group key={name} position={[x, 0, z]}>
                <Prop name={name} />
                <Html position={[0.5, -0.1, 0]} center style={{ fontSize: 12, color: "#111", background: "#fff", padding: "1px 5px", borderRadius: 4, whiteSpace: "nowrap" }}>
                  {name}
                </Html>
                <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.4, -0.01, -0.4]}>
                  <planeGeometry args={[1.6, 1.6]} />
                  <meshStandardMaterial color="#e4e1dd" />
                </mesh>
              </group>
            );
          })}
        </Suspense>
        <OrbitControls makeDefault target={[0, 0.5, 5.5]} />
      </Canvas>
    </div>
  );
}
