"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import type { OrthographicCamera } from "three";
import { WORKSHOP_AGENTS } from "../../../_lib/workshop";
import { ElfBot, type BotState } from "./index";
import styles from "./bots-gallery.module.css";

const STATES: { state: BotState; hint: string }[] = [
  { state: "idle", hint: "rest pose, breathing loop" },
  { state: "walk", hint: "walk cycle in place, phase-offset per elf" },
  { state: "work", hint: "station work loop" },
  { state: "handoff", hint: "carryGift on, passing the parcel" },
  { state: "celebrate", hint: "reveal celebration" }
];

// Software rasterizers (SwiftShader in headless CI, llvmpipe on thin clients)
// render every frame on the CPU. Five live canvases at once starve the main
// thread there, so — like the workshop's own low-power fallback — those
// environments get static poses instead of motion. Everything stays visible.
function detectSoftwareGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return false;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
  } catch {
    return false;
  }
}

// Four evenly spaced columns, symmetric around the origin, so the DOM labels
// below each canvas line up with the elves above them.
const COLUMN_X = [-2.625, -0.875, 0.875, 2.625];

// World units the orthographic camera always keeps in frame: the full bot
// spread plus a margin horizontally, and a bot plus floor context vertically.
const FIT_WIDTH = 9.2;
const FIT_HEIGHT = 2.4;

function CameraRig() {
  const fitted = useRef({ width: 0, height: 0 });

  useFrame(({ camera, size }) => {
    if (fitted.current.width === size.width && fitted.current.height === size.height) return;
    fitted.current = { width: size.width, height: size.height };
    const ortho = camera as OrthographicCamera;
    ortho.position.set(0, 3.2, 6.5);
    ortho.lookAt(0, 0.6, 0);
    ortho.zoom = Math.min(size.height / FIT_HEIGHT, size.width / FIT_WIDTH);
    ortho.updateProjectionMatrix();
  });

  return null;
}

function StageSet() {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0.5]}>
        <planeGeometry args={[24, 7]} />
        <meshStandardMaterial color="#14110e" />
      </mesh>
      <mesh position={[0, 2.5, -2.6]}>
        <planeGeometry args={[24, 5]} />
        <meshStandardMaterial color="#0c0c0c" />
      </mesh>
    </group>
  );
}

// Measures real draw calls inside one row canvas; every row runs one, and the
// gallery keeps the peak across rows. The positive render priority is the
// sanctioned takeover mechanism: React Three Fiber skips its own automatic
// render when any subscriber uses one, and this probe renders instead,
// resetting renderer.info first so the count is exact for a single frame.
// Reports the peak seen, because the first frames can run before the Suspense
// boundary resolves and would undercount.
function RenderProbe({ onSample }: { onSample: (calls: number) => void }) {
  const peak = useRef(0);

  useFrame(({ gl, scene, camera }) => {
    gl.info.autoReset = false;
    gl.info.reset();
    gl.render(scene, camera);
    const calls = gl.info.render.calls;
    if (calls > peak.current) {
      peak.current = calls;
      onSample(calls);
    }
  }, 1);

  return null;
}

function StateRow({
  state,
  index,
  hint,
  staticPoses,
  probe
}: {
  state: BotState;
  index: number;
  hint: string;
  staticPoses: boolean;
  probe: ((calls: number) => void) | null;
}) {
  return (
    <section className={styles.row} data-testid="bot-state-row" data-state={state}>
      <header className={styles.rowHead}>
        <span className={styles.stateIndex}>{String(index + 1).padStart(2, "0")}</span>
        <h2 className={styles.stateName}>{state}</h2>
        <span className={styles.stateHint}>{hint}</span>
      </header>
      <div className={styles.stage}>
        <Canvas
          orthographic
          camera={{ position: [0, 3.2, 6.5], zoom: 90, near: 0.1, far: 60 }}
          dpr={[1, 1.5]}
          frameloop={staticPoses ? "demand" : "always"}
          gl={{ antialias: true, alpha: false, powerPreference: "default" }}
          onCreated={({ gl }) => {
            gl.setClearColor("#0a0a0a");
          }}
        >
          <CameraRig />
          <hemisphereLight args={["#f4f2ef", "#0a0a0a", 0.5]} />
          <directionalLight position={[2.5, 4, 3]} intensity={1.1} color="#f4efe6" />
          <directionalLight position={[-3, 2.5, -2]} intensity={0.45} color="#dfe8ff" />
          <StageSet />
          <Suspense fallback={null}>
            {WORKSHOP_AGENTS.map((agent, column) => (
              <ElfBot
                key={agent.id}
                agent={agent.id}
                state={state}
                phase={column * 0.8}
                carryGift={state === "handoff"}
                position={[COLUMN_X[column] ?? 0, 0, 0]}
              />
            ))}
          </Suspense>
          {probe ? <RenderProbe onSample={probe} /> : null}
        </Canvas>
      </div>
      <ul className={styles.cells}>
        {WORKSHOP_AGENTS.map((agent) => (
          <li key={agent.id} className={styles.cell} data-testid="bot-card" data-agent={agent.id} data-state={state}>
            <span className={styles.dot} style={{ background: agent.color }} aria-hidden="true" />
            <span className={styles.cellText}>
              <span className={styles.agentName}>{agent.name}</span>
              <span className={styles.duty}>{agent.duty}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BotGallery() {
  const [ready, setReady] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [softwareGL, setSoftwareGL] = useState(false);
  const [drawCalls, setDrawCalls] = useState<number | null>(null);

  useEffect(() => {
    // Gives first frames and texture loads a moment before tests look at the page.
    const timer = window.setTimeout(() => setReady(true), 800);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReducedMotion(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (detectSoftwareGL()) setSoftwareGL(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const staticPoses = reducedMotion || softwareGL;

  const sample = useCallback((calls: number) => {
    setDrawCalls((previous) => (previous === null || calls > previous ? calls : previous));
  }, []);

  return (
    <div className={styles.gallery} data-testid="bots-gallery">
      <header className={styles.head}>
        <div>
          <p className={styles.kicker}>Bot gallery · Dev</p>
          <h1 className={styles.title}>ElfBot matrix</h1>
          <p className={styles.meta}>
            4 agents × 5 states · one canvas per row, four elves per canvas · no live data
            {reducedMotion ? " · reduced motion: static poses" : ""}
            {softwareGL ? " · software GL: static poses" : ""}
            {ready ? (
              <span className={styles.ready} data-testid="bots-ready">
                ready
              </span>
            ) : null}
          </p>
        </div>
        <p className={styles.probe} data-testid="draw-call-count" data-calls={drawCalls ?? undefined}>
          {drawCalls ?? "··"}
          <span>draw calls · peak row · measured</span>
        </p>
      </header>
      <div className={styles.rows}>
        {STATES.map((row, index) => (
          <StateRow
            key={row.state}
            state={row.state}
            index={index}
            hint={row.hint}
            staticPoses={staticPoses}
            probe={sample}
          />
        ))}
      </div>
      <p className={styles.footnote}>
        Probe counts real WebGL draw calls in every row canvas (4 elves, floor, backdrop each) and shows the peak;
        handoff elves also carry a gift. Orthographic camera, no post-processing. Dev preview only, nothing here is
        game data.
      </p>
    </div>
  );
}
