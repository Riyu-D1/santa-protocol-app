"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Line } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { EffectComposer, Bloom, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  MathUtils,
  type Group,
  type Mesh,
  type MeshStandardMaterial
} from "three";
import { WORKSHOP_AGENTS, type WorkshopAgentId, type WorkshopEvent } from "../../_lib/workshop";
import { ElfBot, type BotState } from "./bots";

const CAMERA_POSITION: [number, number, number] = [0, 0.5, 5.5];
const BOT_POSITION: [number, number, number] = [0, -0.72, -0.06];
const BOT_SCALE = 0.7;

const BOT_PHASES: Record<WorkshopAgentId, number> = {
  santa: 0,
  interviewer: 0.8,
  giftscout: 1.6,
  matchmaker: 2.4,
  treasurer: 3.2
};

const POSITIONS: Record<WorkshopAgentId, [number, number, number]> = {
  santa: [-2.35, 0.2, 0.35],
  interviewer: [-1.15, -0.05, -0.45],
  giftscout: [0, 0.45, -0.95],
  matchmaker: [1.15, -0.05, -0.45],
  treasurer: [2.35, 0.2, 0.35]
};

const FLAKES = 70;
const HANDOFF_STATE_MS = 320;

function headingTowardCamera(position: [number, number, number]): number {
  const botZ = position[2] + BOT_POSITION[2];
  return Math.atan2(CAMERA_POSITION[0] - position[0], CAMERA_POSITION[2] - botZ);
}

function botStateFor(
  id: WorkshopAgentId,
  active: WorkshopEvent | null,
  handoff: { from: WorkshopAgentId; to: WorkshopAgentId } | null
): BotState {
  if (handoff?.from === id || handoff?.to === id) return "handoff";
  if (active?.agent === id) return "work";
  return "idle";
}

function useBriefHandoff(
  handoff: { from: WorkshopAgentId; to: WorkshopAgentId } | null,
  active: WorkshopEvent | null
): { from: WorkshopAgentId; to: WorkshopAgentId } | null {
  const key = handoff && active ? `${active.id}:${handoff.from}:${handoff.to}` : null;
  const [expiredKey, setExpiredKey] = useState<string | null>(null);

  useEffect(() => {
    if (!key) return;
    const timer = window.setTimeout(() => setExpiredKey(key), HANDOFF_STATE_MS);
    return () => window.clearTimeout(timer);
  }, [key]);

  if (!handoff || !key || expiredKey === key) return null;
  return handoff;
}

function Room() {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.15, 0]}>
        <planeGeometry args={[12, 8]} />
        <meshStandardMaterial color="#14110e" />
      </mesh>
      <mesh position={[0, 1.15, -2.45]}>
        <planeGeometry args={[12, 5]} />
        <meshStandardMaterial color="#0c0c0c" />
      </mesh>
      <mesh position={[0, 1.55, -2.4]}>
        <planeGeometry args={[1.5, 0.85]} />
        <meshStandardMaterial color="#160d0f" emissive="#C8102E" emissiveIntensity={0.45} />
      </mesh>
      <ambientLight intensity={0.4} />
      <directionalLight position={[2.5, 4, 3]} intensity={0.9} color="#f4efe6" />
    </group>
  );
}

function Snow() {
  const geometry = useMemo(() => {
    const positions = new Float32Array(FLAKES * 3);
    for (let index = 0; index < FLAKES; index += 1) {
      positions[index * 3] = (index % 10) * 0.72 - 3.2;
      positions[index * 3 + 1] = (index % 8) * 0.48;
      positions[index * 3 + 2] = (index % 6) * 0.35 - 1.1;
    }
    const next = new BufferGeometry();
    next.setAttribute("position", new BufferAttribute(positions, 3));
    return next;
  }, []);

  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((_, delta) => {
    const attribute = geometry.getAttribute("position");
    const values = attribute.array as Float32Array;
    const step = Math.min(delta, 0.1);
    for (let index = 0; index < FLAKES; index += 1) {
      const y = index * 3 + 1;
      values[y] = (values[y] ?? 0) - step * 0.22;
      if ((values[y] ?? 0) < -0.5) values[y] = 3.3;
    }
    attribute.needsUpdate = true;
  });

  return (
    <points geometry={geometry} frustumCulled={false}>
      <pointsMaterial color="#ffffff" size={0.03} sizeAttenuation transparent opacity={0.7} depthWrite={false} />
    </points>
  );
}

function Station({
  id,
  active,
  state
}: {
  id: WorkshopAgentId;
  active: boolean;
  state: BotState;
}) {
  const agent = WORKSHOP_AGENTS.find((item) => item.id === id) ?? WORKSHOP_AGENTS[0];
  const lamp = useRef<MeshStandardMaterial>(null);
  const position = POSITIONS[id];

  useFrame((_, delta) => {
    const material = lamp.current;
    if (!material) return;
    const target = active ? 7 : 0.35;
    const next = MathUtils.damp(material.emissiveIntensity, target, 5, Math.min(delta, 0.1));
    material.emissiveIntensity = Math.abs(next - target) > 0.02 ? next : target;
  });

  return (
    <group position={position}>
      <ElfBot
        agent={id}
        state={state}
        carryGift={state === "handoff"}
        phase={BOT_PHASES[id]}
        position={BOT_POSITION}
        rotation={[0, headingTowardCamera(position), 0]}
        scale={BOT_SCALE}
      />
      <mesh position={[0, -0.5, 0.26]}>
        <sphereGeometry args={[0.055, 16, 16]} />
        <meshStandardMaterial ref={lamp} color="#111111" emissive={agent.color} emissiveIntensity={0.35} />
      </mesh>
      <mesh position={[0, -0.78, 0]}>
        <boxGeometry args={[0.92, 0.1, 0.46]} />
        <meshStandardMaterial color="#241c16" />
      </mesh>
    </group>
  );
}

function ScanBeam({ on }: { on: boolean }) {
  const beam = useRef<Mesh>(null);
  useFrame((_, delta) => {
    if (!on || !beam.current) return;
    beam.current.rotation.y += Math.min(delta, 0.1) * 1.3;
  });
  if (!on) return null;
  return (
    <mesh ref={beam} position={POSITIONS.giftscout} rotation={[0.55, 0, 0]}>
      <cylinderGeometry args={[0.02, 0.42, 1.05, 10, 1, true]} />
      <meshBasicMaterial color="#1F8A8A" transparent opacity={0.4} side={DoubleSide} />
    </mesh>
  );
}

function PairShuffle({ on }: { on: boolean }) {
  const group = useRef<Group>(null);
  const started = useRef<number | null>(null);

  useFrame((state) => {
    const cards = group.current;
    if (!cards) return;
    if (!on) {
      started.current = null;
      cards.children.forEach((child, index) => {
        child.position.x = (index - 2) * 0.22;
        child.position.y = 0;
      });
      return;
    }
    if (started.current === null) started.current = state.clock.elapsedTime;
    const elapsed = Math.min(1.05, state.clock.elapsedTime - started.current);
    cards.children.forEach((child, index) => {
      const moving = elapsed < 1;
      child.position.x = (index - 2) * 0.22 + (moving ? Math.sin(elapsed * 9 + index) * 0.14 : 0);
      child.position.y = moving ? Math.abs(Math.sin(elapsed * 7 + index)) * 0.1 : 0;
    });
  });

  return (
    <group ref={group} position={[POSITIONS.matchmaker[0], -0.15, -0.15]}>
      {Array.from({ length: 5 }, (_, index) => (
        <mesh key={index} position={[(index - 2) * 0.22, 0, 0]}>
          <boxGeometry args={[0.16, 0.22, 0.02]} />
          <meshStandardMaterial color="#161616" emissive="#6E5AA6" emissiveIntensity={on ? 1.8 : 0.15} />
        </mesh>
      ))}
    </group>
  );
}

function HandoffGlow({ from, to }: { from: WorkshopAgentId; to: WorkshopAgentId }) {
  const dot = useRef<Mesh>(null);
  const progress = useRef(0);
  const key = `${from}:${to}`;
  const seen = useRef("");

  useFrame((_, delta) => {
    if (!dot.current) return;
    if (seen.current !== key) {
      seen.current = key;
      progress.current = 0;
    }
    progress.current = Math.min(1, progress.current + Math.min(delta, 0.1) / 0.85);
    const start = POSITIONS[from];
    const end = POSITIONS[to];
    dot.current.position.set(
      start[0] + (end[0] - start[0]) * progress.current,
      start[1] + 0.35 + (end[1] - start[1]) * progress.current,
      start[2] + (end[2] - start[2]) * progress.current
    );
  });

  const start = POSITIONS[from];
  const end = POSITIONS[to];
  return (
    <group>
      <Line
        points={[
          [start[0], start[1] + 0.35, start[2]],
          [end[0], end[1] + 0.35, end[2]]
        ]}
        color="#f4f2ef"
        lineWidth={1.5}
        transparent
        opacity={0.7}
      />
      <mesh ref={dot}>
        <sphereGeometry args={[0.045, 12, 12]} />
        <meshStandardMaterial color="#f4f2ef" emissive="#ffffff" emissiveIntensity={6} />
      </mesh>
    </group>
  );
}

function Scene({
  active,
  handoff,
  playerCount
}: {
  active: WorkshopEvent | null;
  handoff: { from: WorkshopAgentId; to: WorkshopAgentId } | null;
  playerCount: number;
}) {
  const motes = Math.min(playerCount, 8);
  const briefHandoff = useBriefHandoff(handoff, active);
  return (
    <>
      <Room />
      <Snow />
      <Suspense fallback={null}>
        {WORKSHOP_AGENTS.map((agent) => (
          <Station
            key={agent.id}
            id={agent.id}
            active={active?.agent === agent.id}
            state={botStateFor(agent.id, active, briefHandoff)}
          />
        ))}
      </Suspense>
      <ScanBeam on={active?.kind === "search"} />
      <PairShuffle on={active?.kind === "draw"} />
      {handoff ? <HandoffGlow from={handoff.from} to={handoff.to} /> : null}
      <group position={[-2.1, -0.98, 0.9]}>
        {Array.from({ length: motes }, (_, index) => (
          <mesh key={index} position={[index * 0.26, 0, 0]}>
            <sphereGeometry args={[0.045, 10, 10]} />
            <meshBasicMaterial color="#f4f2ef" />
          </mesh>
        ))}
      </group>
      <EffectComposer multisampling={0}>
        <Bloom luminanceThreshold={1} mipmapBlur intensity={0.42} radius={0.35} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    </>
  );
}

export default function WorkshopScene(props: {
  active: WorkshopEvent | null;
  handoff: { from: WorkshopAgentId; to: WorkshopAgentId } | null;
  playerCount: number;
}) {
  return (
    <Canvas
      camera={{ position: CAMERA_POSITION, fov: 38 }}
      dpr={[1, 1.25]}
      frameloop="always"
      gl={{ antialias: false, alpha: false, powerPreference: "default" }}
      onCreated={({ gl }) => {
        gl.setClearColor("#0a0a0a");
      }}
    >
      <Scene {...props} />
    </Canvas>
  );
}
