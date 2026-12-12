"use client";

import { useMemo, useRef } from "react";
import { useFrame, type ThreeElements } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import {
  AdditiveBlending,
  CanvasTexture,
  MathUtils,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Group,
  type Sprite
} from "three";
import type { WorkshopAgentId } from "../../../_lib/workshop";
import { PALETTE, STATION_ORDER, type BotState } from "../scene/layout";

export interface ElfBotProps extends Omit<ThreeElements["group"], "ref"> {
  agent: WorkshopAgentId;
  /** Read every frame through a ref by the bot itself; parent updates it. */
  stateRef: { current: BotState };
  /** Whether the bot holds a glowing gift box. */
  carryingRef?: { current: boolean };
  /** Ground speed in m/s, drives stride and bounce. Optional; walking assumes 1.6 m/s without it. */
  speedRef?: { current: number };
}

// ---------- shared, matte materials (created once, reused by all five bots) ----------

interface BotMaterials {
  snow: MeshStandardMaterial;
  red: MeshStandardMaterial;
  redDeep: MeshStandardMaterial;
  ink: MeshStandardMaterial;
  line: MeshStandardMaterial;
  eye: MeshBasicMaterial;
  gift: MeshStandardMaterial;
  ribbon: MeshStandardMaterial;
  lens: MeshStandardMaterial;
}

let materials: BotMaterials | null = null;

function botMaterials(): BotMaterials {
  if (materials) return materials;
  const matte = (color: string, roughness = 0.82) => new MeshStandardMaterial({ color, roughness, metalness: 0 });
  materials = {
    snow: matte(PALETTE.snow, 0.7),
    red: matte(PALETTE.red),
    redDeep: matte(PALETTE.redDeep),
    ink: matte(PALETTE.ink, 0.55),
    line: matte(PALETTE.line),
    eye: new MeshBasicMaterial({ color: PALETTE.snow, toneMapped: false }),
    gift: new MeshStandardMaterial({ color: PALETTE.red, emissive: PALETTE.red, emissiveIntensity: 0.55, roughness: 0.6 }),
    ribbon: new MeshStandardMaterial({ color: PALETTE.snow, emissive: PALETTE.snow, emissiveIntensity: 0.35, roughness: 0.6 }),
    lens: new MeshStandardMaterial({ color: PALETTE.snow, emissive: PALETTE.snow, emissiveIntensity: 0.6, roughness: 0.4 })
  };
  return materials;
}

let haloTexture: CanvasTexture | null = null;

/** Soft radial glow for the gift halo sprite. */
function halo(): CanvasTexture {
  if (haloTexture) return haloTexture;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(0.35, "rgba(255,255,255,0.35)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  haloTexture = new CanvasTexture(canvas);
  haloTexture.colorSpace = SRGBColorSpace;
  return haloTexture;
}

// ---------- animation helpers ----------

const damp = MathUtils.damp;

/** Small deterministic PRNG so each bot blinks and fidgets on its own schedule. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface AnimState {
  /** Blend weights per state, damped toward 0/1. */
  w: Record<BotState, number>;
  stride: number;
  blinkIn: number;
  blink: number;
  tiltIn: number;
  tiltTarget: number;
  hop: number;
  carry: number;
  wasCarrying: boolean;
  rand: () => number;
}

function createAnim(index: number): AnimState {
  const rand = rng(index * 7919 + 17);
  const w = { idle: 1, walk: 0, work: 0, handoff: 0, return: 0, celebrate: 0 };
  return { w, stride: rand() * 6, blinkIn: 1 + rand() * 3, blink: 0, tiltIn: 2 + rand() * 4, tiltTarget: 0, hop: 0, carry: 0, wasCarrying: false, rand };
}

const STATES: BotState[] = ["idle", "walk", "work", "handoff", "return", "celebrate"];
const HOP_SECONDS = 0.38;

/**
 * A procedural toy elf bot, ~1.1 m tall (Santa is bigger). Feet on the floor at the origin,
 * facing +Z. All motion comes from stateRef/carryingRef/speedRef in useFrame.
 */
export function ElfBot({ agent, stateRef, carryingRef, speedRef, ...group }: ElfBotProps) {
  const m = botMaterials();
  const index = Math.max(0, STATION_ORDER.indexOf(agent));
  const isSanta = agent === "santa";

  const body = useRef<Group>(null);
  const head = useRef<Group>(null);
  const hat = useRef<Group>(null);
  const armL = useRef<Group>(null);
  const armR = useRef<Group>(null);
  const footL = useRef<Group>(null);
  const footR = useRef<Group>(null);
  const eyes = useRef<Group>(null);
  const gift = useRef<Group>(null);
  const glow = useRef<Sprite>(null);

  // Mutable per-frame animation state; created on the first frame.
  const anim = useRef<AnimState | null>(null);

  const haloMap = useMemo(() => halo(), []);

  useFrame((frame, rawDelta) => {
    const dt = Math.min(rawDelta, 1 / 20);
    const t = frame.clock.elapsedTime + index * 1.37;
    const state = stateRef.current;
    const carrying = carryingRef?.current ?? false;
    anim.current ??= createAnim(index);
    const a = anim.current;

    for (const s of STATES) a.w[s] = damp(a.w[s], s === state ? 1 : 0, 9, dt);
    const walkW = a.w.walk + a.w.return;
    const speed = speedRef ? speedRef.current : walkW > 0.5 ? 1.6 : 0;
    const pace = Math.min(speed / 1.6, 1.6);

    // Stride phase: ~2 steps per metre.
    a.stride += dt * speed * Math.PI * 1.9;
    const sw = Math.sin(a.stride);

    // Release hop: carrying falls while handing off.
    if (a.wasCarrying && !carrying && state === "handoff") a.hop = HOP_SECONDS;
    a.wasCarrying = carrying;
    a.hop = Math.max(0, a.hop - dt);
    const hopY = a.hop > 0 ? Math.sin(Math.PI * (1 - a.hop / HOP_SECONDS)) * 0.11 : 0;

    // Celebrate: jump cycle with squash on landing and stretch in the air.
    const cycle = (t * 1.15) % 1;
    const air = cycle < 0.68 ? cycle / 0.68 : -1;
    const jumpY = air >= 0 ? 4 * air * (1 - air) * 0.32 : 0;
    const land = air < 0 ? Math.sin(((cycle - 0.68) / 0.32) * Math.PI) : 0;
    const stretch = air >= 0 ? Math.sin(air * Math.PI) * 0.07 : -land * 0.14;

    const breathe = Math.sin(t * 2.1) * 0.012;
    const bounce = Math.abs(sw) * 0.05 * pace;
    const y = breathe * (a.w.idle + a.w.work) + bounce * walkW + jumpY * a.w.celebrate + hopY;
    const sy = 1 + stretch * a.w.celebrate + breathe * 0.6 * a.w.idle - Math.abs(Math.cos(a.stride)) * 0.025 * walkW * pace;

    if (body.current) {
      body.current.position.y = y;
      body.current.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));
      // Lean into the walk.
      body.current.rotation.x = damp(body.current.rotation.x, 0.09 * pace * walkW, 6, dt);
      body.current.rotation.z = sw * 0.035 * walkW;
    }

    // Head: occasional tilt while idle, nod while working, look up when celebrating.
    a.tiltIn -= dt;
    if (a.tiltIn <= 0) {
      a.tiltTarget = a.tiltTarget === 0 ? (a.rand() - 0.5) * 0.36 : 0;
      a.tiltIn = a.tiltTarget === 0 ? 2.5 + a.rand() * 4 : 0.9 + a.rand() * 0.8;
    }
    if (head.current) {
      const tilt = a.tiltTarget * (a.w.idle + a.w.handoff * 0.5);
      head.current.rotation.z = damp(head.current.rotation.z, tilt, 5, dt);
      const nod = Math.sin(t * 7) * 0.06 * a.w.work - 0.18 * a.w.celebrate + 0.12 * a.w.handoff;
      head.current.rotation.x = damp(head.current.rotation.x, nod, 8, dt);
    }
    // Hat lags the body bob a little.
    if (hat.current) hat.current.rotation.x = damp(hat.current.rotation.x, -0.22 - (bounce * walkW + jumpY * a.w.celebrate) * 1.4, 10, dt);

    // Blink.
    a.blinkIn -= dt;
    if (a.blinkIn <= 0) {
      a.blink = 0.13;
      a.blinkIn = 2.2 + a.rand() * 3.5;
    }
    a.blink = Math.max(0, a.blink - dt);
    if (eyes.current) eyes.current.scale.y = a.blink > 0 ? 0.15 : damp(eyes.current.scale.y, a.w.celebrate > 0.5 ? 0.55 : 1, 14, dt);

    // Arms. Negative rotation.x swings an arm forward.
    a.carry = damp(a.carry, carrying ? 1 : 0, 10, dt);
    const swing = sw * 0.65 * pace * walkW;
    const type = Math.sin(t * 17) * 0.16;
    const hold = Math.max(a.carry, a.w.handoff);
    const wave = Math.sin(t * 11) * 0.35;
    if (armL.current && armR.current) {
      const baseL = swing * (1 - hold) - (1.05 + type) * a.w.work - 1.25 * hold;
      const baseR = -swing * (1 - hold) - (1.05 - type) * a.w.work - 1.25 * hold;
      armL.current.rotation.x = damp(armL.current.rotation.x, baseL * (1 - a.w.celebrate), 14, dt);
      armR.current.rotation.x = damp(armR.current.rotation.x, baseR * (1 - a.w.celebrate), 14, dt);
      const out = 0.16 + 0.12 * a.w.idle * (1 + Math.sin(t * 2.1) * 0.3);
      armL.current.rotation.z = damp(armL.current.rotation.z, out * (1 - a.w.celebrate) + (2.5 + wave) * a.w.celebrate - 0.18 * hold, 12, dt);
      armR.current.rotation.z = damp(armR.current.rotation.z, -out * (1 - a.w.celebrate) - (2.5 - wave) * a.w.celebrate + 0.18 * hold, 12, dt);
    }

    // Feet step forward/back and lift.
    if (footL.current && footR.current) {
      const lift = 0.05 * pace * walkW;
      footL.current.position.z = sw * 0.11 * pace * walkW;
      footR.current.position.z = -sw * 0.11 * pace * walkW;
      footL.current.position.y = Math.max(0, Math.cos(a.stride)) * lift;
      footR.current.position.y = Math.max(0, -Math.cos(a.stride)) * lift;
    }

    // Gift pops in/out with an eased scale and bobs gently.
    if (gift.current) {
      const s = a.carry < 0.02 ? 0 : a.carry * (1 + Math.sin(a.carry * Math.PI) * 0.12);
      gift.current.visible = s > 0;
      gift.current.scale.setScalar(Math.max(s, 1e-4));
      gift.current.position.y = 0.6 + Math.sin(t * 3.2) * 0.012 + bounce * walkW * 0.5;
      gift.current.rotation.y = Math.sin(t * 1.3) * 0.08;
    }
    if (glow.current) glow.current.material.opacity = 0.42 + Math.sin(t * 3.4) * 0.08;
  });

  const scale = isSanta ? 1.16 : 1;
  const torsoMat = isSanta ? m.red : m.snow;

  return (
    <group {...group}>
      <group scale={scale}>
        {/* Feet */}
        <group ref={footL} position={[-0.11, 0, 0]}>
          <mesh material={m.ink} position={[0, 0.05, 0.03]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <capsuleGeometry args={[0.06, 0.08, 4, 12]} />
          </mesh>
        </group>
        <group ref={footR} position={[0.11, 0, 0]}>
          <mesh material={m.ink} position={[0, 0.05, 0.03]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <capsuleGeometry args={[0.06, 0.08, 4, 12]} />
          </mesh>
        </group>

        <group ref={body}>
          {/* Torso */}
          <mesh material={torsoMat} position={[0, 0.47, 0]} castShadow>
            <capsuleGeometry args={[0.23, 0.22, 8, 20]} />
          </mesh>

          {isSanta && <SantaSuit m={m} />}
          {agent === "treasurer" && <TreasurerApron m={m} />}

          {/* Arms pivot at the shoulders. */}
          <group ref={armL} position={[-0.25, 0.68, 0]}>
            <mesh material={torsoMat} position={[0, -0.13, 0]} castShadow>
              <capsuleGeometry args={[0.055, 0.17, 4, 10]} />
            </mesh>
            <mesh material={isSanta ? m.snow : m.red} position={[0, -0.27, 0]}>
              <sphereGeometry args={[0.068, 16, 12]} />
            </mesh>
            {agent === "interviewer" && <Clipboard m={m} />}
          </group>
          <group ref={armR} position={[0.25, 0.68, 0]}>
            <mesh material={torsoMat} position={[0, -0.13, 0]} castShadow>
              <capsuleGeometry args={[0.055, 0.17, 4, 10]} />
            </mesh>
            <mesh material={isSanta ? m.snow : m.red} position={[0, -0.27, 0]}>
              <sphereGeometry args={[0.068, 16, 12]} />
            </mesh>
          </group>

          {/* Head */}
          <group ref={head} position={[0, 0.97, 0]}>
            <mesh material={m.snow} scale={[1, 0.93, 1]} castShadow>
              <sphereGeometry args={[0.24, 28, 20]} />
            </mesh>
            <RoundedBox args={[0.33, 0.17, 0.12]} radius={0.055} smoothness={4} position={[0, 0.01, 0.17]} material={m.ink} />
            <group ref={eyes} position={[0, 0.015, 0.232]}>
              <mesh material={m.eye} position={[-0.068, 0, 0]}>
                <capsuleGeometry args={[0.02, 0.025, 4, 8]} />
              </mesh>
              <mesh material={m.eye} position={[0.068, 0, 0]}>
                <capsuleGeometry args={[0.02, 0.025, 4, 8]} />
              </mesh>
            </group>
            {isSanta && (
              <mesh material={m.snow} position={[0, -0.13, 0.13]} scale={[1, 0.62, 0.7]}>
                <sphereGeometry args={[0.2, 20, 14]} />
              </mesh>
            )}
            {agent === "giftscout" && <Scanner m={m} />}
            <group ref={hat} position={[0, 0.17, -0.01]} rotation={[-0.22, 0, 0]}>
              {agent === "matchmaker" ? <TopHat m={m} /> : <ElfHat m={m} />}
            </group>
          </group>

          {/* Glowing gift, held in front. */}
          <group ref={gift} position={[0, 0.6, 0.36]} visible={false}>
            <mesh material={m.gift} castShadow>
              <boxGeometry args={[0.24, 0.22, 0.22]} />
            </mesh>
            <mesh material={m.ribbon}>
              <boxGeometry args={[0.05, 0.226, 0.226]} />
            </mesh>
            <mesh material={m.ribbon}>
              <boxGeometry args={[0.246, 0.226, 0.05]} />
            </mesh>
            <mesh material={m.ribbon} position={[-0.04, 0.13, 0]} rotation={[0, 0, 0.5]}>
              <torusGeometry args={[0.035, 0.014, 8, 16]} />
            </mesh>
            <mesh material={m.ribbon} position={[0.04, 0.13, 0]} rotation={[0, 0, -0.5]}>
              <torusGeometry args={[0.035, 0.014, 8, 16]} />
            </mesh>
            <sprite ref={glow} scale={[0.85, 0.85, 1]}>
              <spriteMaterial map={haloMap} color={PALETTE.snow} transparent opacity={0.45} depthWrite={false} blending={AdditiveBlending} />
            </sprite>
          </group>
        </group>
      </group>
    </group>
  );
}

// ---------- accessories ----------

function ElfHat({ m }: { m: BotMaterials }) {
  return (
    <>
      <mesh material={m.snow} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <torusGeometry args={[0.2, 0.045, 10, 28]} />
      </mesh>
      <mesh material={m.red} position={[0, 0.22, 0]} castShadow>
        <coneGeometry args={[0.2, 0.4, 24]} />
      </mesh>
      <mesh material={m.snow} position={[0, 0.44, 0]}>
        <sphereGeometry args={[0.065, 16, 12]} />
      </mesh>
    </>
  );
}

function TopHat({ m }: { m: BotMaterials }) {
  return (
    <group rotation={[0.16, 0, 0]}>
      <mesh material={m.ink} position={[0, 0.02, 0]}>
        <cylinderGeometry args={[0.27, 0.27, 0.025, 32]} />
      </mesh>
      <mesh material={m.ink} position={[0, 0.2, 0]} castShadow>
        <cylinderGeometry args={[0.15, 0.14, 0.36, 28]} />
      </mesh>
      <mesh material={m.red} position={[0, 0.07, 0]}>
        <cylinderGeometry args={[0.145, 0.145, 0.055, 28]} />
      </mesh>
    </group>
  );
}

function SantaSuit({ m }: { m: BotMaterials }) {
  return (
    <>
      {/* White hem and belt with buckle. */}
      <mesh material={m.snow} position={[0, 0.22, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.2, 0.045, 10, 28]} />
      </mesh>
      <mesh material={m.ink} position={[0, 0.42, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.226, 0.03, 8, 28]} />
      </mesh>
      <mesh material={m.snow} position={[0, 0.42, 0.25]}>
        <boxGeometry args={[0.09, 0.07, 0.02]} />
      </mesh>
      <mesh material={m.snow} position={[0, 0.79, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.15, 0.04, 8, 24]} />
      </mesh>
    </>
  );
}

function TreasurerApron({ m }: { m: BotMaterials }) {
  return (
    <>
      <RoundedBox args={[0.3, 0.34, 0.03]} radius={0.012} smoothness={2} position={[0, 0.4, 0.215]} rotation={[0.08, 0, 0]} material={m.redDeep} />
      {/* Coin badge. */}
      <group position={[0, 0.63, 0.215]} rotation={[Math.PI / 2 - 0.35, 0, 0]}>
        <mesh material={m.snow}>
          <cylinderGeometry args={[0.055, 0.055, 0.018, 24]} />
        </mesh>
        <mesh material={m.red} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.055, 0.011, 8, 24]} />
        </mesh>
      </group>
    </>
  );
}

function Clipboard({ m }: { m: BotMaterials }) {
  return (
    <group position={[0.02, -0.3, 0.07]} rotation={[-0.25, 0.35, 0.1]}>
      <RoundedBox args={[0.17, 0.23, 0.014]} radius={0.006} smoothness={2} material={m.ink} />
      <mesh material={m.snow} position={[0, -0.01, 0.009]}>
        <planeGeometry args={[0.14, 0.18]} />
      </mesh>
      <mesh material={m.red} position={[0, 0.11, 0.012]}>
        <boxGeometry args={[0.07, 0.03, 0.02]} />
      </mesh>
      {[0.04, 0, -0.04].map((y) => (
        <mesh key={y} material={m.line} position={[0, y, 0.011]}>
          <planeGeometry args={[0.1, 0.012]} />
        </mesh>
      ))}
    </group>
  );
}

function Scanner({ m }: { m: BotMaterials }) {
  // Head-mounted magnifier: a band arm from the temple to a lens over the right eye.
  return (
    <group position={[0.07, 0.03, 0]}>
      <mesh material={m.ink} position={[0.15, 0.03, 0.12]} rotation={[0, 0.9, 0]}>
        <boxGeometry args={[0.03, 0.03, 0.17]} />
      </mesh>
      <group position={[0, 0, 0.27]}>
        <mesh material={m.ink}>
          <torusGeometry args={[0.068, 0.017, 10, 24]} />
        </mesh>
        <mesh material={m.lens}>
          <circleGeometry args={[0.058, 24]} />
        </mesh>
        <mesh material={m.red} position={[0.05, 0.06, 0]}>
          <sphereGeometry args={[0.016, 10, 8]} />
        </mesh>
      </group>
    </group>
  );
}
