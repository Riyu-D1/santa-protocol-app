"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";
import type { SceneBeat, SceneSnapshot } from "../../_lib/beats";
import { Beats } from "./scene/Beats";
import { Cast } from "./scene/Cast";
import { Environment } from "./scene/Environment";
import { CAMERA_FOV, CAMERA_HOME, CAMERA_TARGET, PALETTE } from "./scene/layout";
import { createRuntime, SceneRuntimeContext } from "./scene/runtime";
import { Snow } from "./scene/Snow";

export interface WorkshopSceneProps {
  beat: SceneBeat | null;
  snapshot: SceneSnapshot;
  onHandoff?: (active: boolean) => void;
}

/**
 * The 3D Elf Workshop. Client-only and loaded through next/dynamic, so three.js stays in an
 * async chunk. Owns the Canvas, the DOM overlay for drei Html, and the shared runtime.
 */
export default function WorkshopScene({ beat, snapshot, onHandoff }: WorkshopSceneProps) {
  const overlay = useRef<HTMLDivElement>(null);
  const runtime = useMemo(() => createRuntime(overlay), []);
  const [dpr, setDpr] = useState<number | [number, number]>([1, 1.75]);
  const [lowDetail, setLowDetail] = useState(false);

  // Every live beat sends a gust through the snow, blowing away from the acting station.
  useEffect(() => {
    if (!beat) return;
    runtime.gust.value = 1;
    const angle = (beat.seq * 2.399) % (Math.PI * 2);
    runtime.gust.dir.set(Math.cos(angle), 0, Math.sin(angle) * 0.4).normalize();
  }, [beat, runtime]);

  return (
    <SceneRuntimeContext.Provider value={runtime}>
      <div style={{ position: "absolute", inset: 0 }}>
        <Canvas
          dpr={dpr}
          camera={{ position: CAMERA_HOME, fov: CAMERA_FOV, near: 0.1, far: 80 }}
          gl={{ antialias: true, powerPreference: "high-performance" }}
          onCreated={({ camera }) => camera.lookAt(...CAMERA_TARGET)}
        >
          <color attach="background" args={[PALETTE.paper]} />
          <fog attach="fog" args={[PALETTE.paper, 16, 34]} />
          <PerformanceMonitor
            flipflops={3}
            onDecline={() => {
              setDpr(1);
              setLowDetail(true);
            }}
            onFallback={() => {
              setDpr(1);
              setLowDetail(true);
            }}
          />
          <Suspense fallback={null}>
            <Environment lowDetail={lowDetail} />
            <Snow count={lowDetail ? 450 : 1100} />
            <Cast beat={beat} snapshot={snapshot} onHandoff={onHandoff} />
            <Beats beat={beat} snapshot={snapshot} />
          </Suspense>
        </Canvas>
        <div ref={overlay} style={{ position: "absolute", inset: 0, pointerEvents: "none" }} />
      </div>
    </SceneRuntimeContext.Provider>
  );
}
