"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Environment as HdriEnvironment, PerformanceMonitor } from "@react-three/drei";
import type { SceneBeat, SceneSnapshot } from "../../_lib/beats";
import { Beats } from "./scene/Beats";
import { Cast } from "./scene/Cast";
import { Environment } from "./scene/Environment";
import { CAMERA_FOV, CAMERA_HOME, CAMERA_TARGET } from "./scene/layout";
import { HDRI_URL } from "./models/assets";
import { attachOverlay, createRuntime, kickGust, SceneRuntimeContext } from "./scene/runtime";
import { Snow } from "./scene/Snow";
import { Backdrop, SKY_HORIZON } from "./scene/Backdrop";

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
  const [runtime] = useState(() => createRuntime());
  const [overlayReady, setOverlayReady] = useState(false);

  // Html portals need the overlay element before the scene parts mount.
  const bindOverlay = useCallback(
    (element: HTMLDivElement | null) => {
      attachOverlay(runtime, element);
      setOverlayReady(element !== null);
    },
    [runtime]
  );
  const [dpr, setDpr] = useState<number | [number, number]>([1, 1.75]);
  const [lowDetail, setLowDetail] = useState(false);

  // Every live beat sends a gust through the snow, blowing away from the acting station.
  useEffect(() => {
    if (!beat) return;
    kickGust(runtime, beat.seq);
  }, [beat, runtime]);

  return (
    <SceneRuntimeContext.Provider value={runtime}>
      <div style={{ position: "absolute", inset: 0 }}>
        <Canvas
          dpr={dpr}
          shadows={!lowDetail}
          camera={{ position: CAMERA_HOME, fov: CAMERA_FOV, near: 0.1, far: 80 }}
          gl={{ antialias: true, powerPreference: "high-performance" }}
          onCreated={({ camera }) => camera.lookAt(...CAMERA_TARGET)}
        >
          <color attach="background" args={[SKY_HORIZON]} />
          {/* Warm horizon fog: the snowy ground and distant pines fade into the sky. */}
          <fog attach="fog" args={[SKY_HORIZON, 18, 40]} />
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
          {overlayReady ? (
          <Suspense fallback={null}>
            <Backdrop />
            {/* Soft studio ambience: keeps the matte toys readable without a CDN fetch. */}
            <HdriEnvironment files={HDRI_URL} background={false} environmentIntensity={0.35} />
            <Environment lowDetail={lowDetail} />
            <Snow count={lowDetail ? 450 : 1100} />
            <Cast beat={beat} snapshot={snapshot} onHandoff={onHandoff} />
            <Beats beat={beat} snapshot={snapshot} />
          </Suspense>
          ) : null}
        </Canvas>
        {/* Subtle warm vignette over the canvas, under the Html overlay. */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            background: "radial-gradient(ellipse at 50% 45%, rgb(255 236 214 / 0) 55%, rgb(176 92 48 / 0.16) 100%)"
          }}
        />
        <div ref={bindOverlay} style={{ position: "absolute", inset: 0, pointerEvents: "none" }} />
      </div>
    </SceneRuntimeContext.Provider>
  );
}
