"use client";

import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import { Color, MeshPhysicalMaterial, type Group, type MeshStandardMaterial } from "three";
import type { SceneBeat, ScenePlayer, SceneSnapshot } from "../../../../_lib/beats";
import { PALETTE, PHONE_POSITION, PHONE_SCREEN, type Vec3 } from "../layout";
import { useSceneRuntime } from "../runtime";
import {
  arcPoint,
  clampDelta,
  damp,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  hash01,
  lerp,
  lobbySlot,
  MAX_LOBBY
} from "./motion";
import { GEO, MAT, Tag } from "./shared";
import styles from "./beats.module.css";

/**
 * Players as snow globes in the lobby row, the giant phone with the group chat on its screen,
 * and the arc a globe flies along into the phone on each player_added beat.
 */

const GLOBE_R = 0.3;
const POP_S = 0.45;
const PUFF_S = 0.6;
const FLIGHT_S = 0.9;
const MAX_FLIGHTS = 3;
const MAX_AVATARS = 12;
const FLAKES = 6;
const PUFF = 5;

const glass = new MeshPhysicalMaterial({
  color: PALETTE.snow,
  transparent: true,
  opacity: 0.3,
  roughness: 0.05,
  metalness: 0,
  clearcoat: 1,
  clearcoatRoughness: 0.05,
  depthWrite: false
});

export interface PlayersProps {
  beat: SceneBeat | null;
  snapshot: SceneSnapshot;
}

interface Flight {
  key: string;
  from: Vec3;
}

export function Players({ beat, snapshot }: PlayersProps) {
  const runtime = useSceneRuntime();
  const players = snapshot.players;
  const lobby = players.filter((p) => !p.inChat).slice(0, MAX_LOBBY);
  const chat = players.filter((p) => p.inChat);
  const chatKey = chat.map((p) => p.id).join("|");
  const lobbyKey = lobby.map((p) => p.id).join("|");

  // Players present on first mount appear at rest; only later joins pop.
  const [initialIds] = useState(() => new Set(players.map((p) => p.id)));

  // Diff against the previous render (React's "store info from previous renders" pattern) to find
  // who just moved into the chat and where their globe was.
  const [prev, setPrev] = useState({ chatKey, lobbyKey });
  const [fresh, setFresh] = useState<{ ids: string[]; flights: Flight[] }>({ ids: [], flights: [] });
  if (prev.chatKey !== chatKey || prev.lobbyKey !== lobbyKey) {
    const before = new Set(prev.chatKey.split("|").filter(Boolean));
    const prevLobby = prev.lobbyKey.split("|").filter(Boolean);
    const ids = chat.map((p) => p.id).filter((id) => !before.has(id));
    const flights = ids
      .filter((id) => prevLobby.includes(id))
      .slice(-MAX_FLIGHTS)
      .map((id) => ({ key: `${id}:${chatKey}`, from: lobbySlot(prevLobby.indexOf(id), prevLobby.length) }));
    if (prev.chatKey !== chatKey) setFresh({ ids, flights });
    setPrev({ chatKey, lobbyKey });
  }

  const adding = beat?.kind === "player_added";
  const flights = adding && !runtime.reducedMotion ? fresh.flights : [];
  const freshIds = adding ? new Set(fresh.ids) : new Set<string>();

  return (
    <group>
      {lobby.map((player, index) => (
        <Globe
          key={player.id}
          player={player}
          slot={lobbySlot(index, lobby.length)}
          phase={hash01(index + player.id.length)}
          pop={!initialIds.has(player.id)}
        />
      ))}
      {flights.map((flight) => (
        <FlyingGlobe key={flight.key} from={flight.from} />
      ))}
      <Phone on={snapshot.groupCreated} chat={chat} freshIds={freshIds} />
    </group>
  );
}

interface GlobeProps {
  player: ScenePlayer;
  slot: Vec3;
  phase: number;
  pop: boolean;
}

function Globe({ player, slot, phase, pop }: GlobeProps) {
  const runtime = useSceneRuntime();
  const root = useRef<Group>(null);
  const body = useRef<Group>(null);
  const flakes = useRef<Group>(null);
  const puff = useRef<Group>(null);
  // Pop clock; starts finished for globes that were already there.
  const age = useRef(pop && !runtime.reducedMotion ? 0 : POP_S + PUFF_S);
  const time = useRef(phase * 10);

  useFrame((_, rawDelta) => {
    const delta = clampDelta(rawDelta);
    const g = root.current;
    if (!g) return;
    const still = runtime.reducedMotion;
    age.current += delta;
    time.current += delta;

    // Reflow: ease toward the slot (snap when reduced motion).
    if (still) g.position.set(slot[0], slot[1], slot[2]);
    else {
      g.position.x = damp(g.position.x, slot[0], 6, delta);
      g.position.z = damp(g.position.z, slot[2], 6, delta);
      g.position.y = slot[1] + Math.sin(time.current * 1.6 + phase * 6.28) * 0.05;
    }

    if (body.current) body.current.scale.setScalar(easeOutBack(age.current / POP_S, 2.2));
    if (flakes.current && !still) flakes.current.rotation.y += delta * 0.6;

    const p = puff.current;
    if (p) {
      const t = age.current / PUFF_S;
      p.visible = t < 1;
      if (p.visible) {
        const spread = easeOutCubic(t) * 0.55;
        p.children.forEach((child, i) => {
          const a = (i / PUFF) * Math.PI * 2;
          child.position.set(Math.cos(a) * spread, 0.1 + spread * 0.4, Math.sin(a) * spread * 0.6);
          child.scale.setScalar(0.07 * (1 - t));
        });
      }
    }
  });

  return (
    <group ref={root} position={slot}>
      <group ref={body}>
        <mesh geometry={GEO.puck} material={MAT.redDeep} position={[0, 0.06, 0]} scale={[0.24, 0.12, 0.24]} />
        <mesh geometry={GEO.sphere} material={MAT.snow} position={[0, 0.14, 0]} scale={[0.22, 0.05, 0.22]} />
        <group ref={flakes} position={[0, 0.12 + GLOBE_R, 0]}>
          {Array.from({ length: FLAKES }, (_, i) => (
            <mesh
              key={i}
              geometry={GEO.sphereLow}
              material={MAT.snow}
              position={[
                Math.cos(i * 2.1) * 0.15 * hash01(i + 1),
                (hash01(i + 7) - 0.4) * 0.3,
                Math.sin(i * 2.1) * 0.15 * hash01(i + 3)
              ]}
              scale={0.018}
            />
          ))}
        </group>
        <mesh geometry={GEO.sphere} material={glass} position={[0, 0.12 + GLOBE_R, 0]} scale={GLOBE_R} renderOrder={2} />
      </group>
      <group ref={puff} visible={false}>
        {Array.from({ length: PUFF }, (_, i) => (
          <mesh key={i} geometry={GEO.sphereLow} material={MAT.snow} scale={0} />
        ))}
      </group>
      <Tag position={[0, 0.12 + GLOBE_R * 2 + 0.22, 0]}>
        <div data-testid="player-bubble" className={styles.bubble}>
          <span className={styles.initials}>{player.initials}</span>
          {player.label}
        </div>
      </Tag>
    </group>
  );
}

/** A globe that arcs from its lobby slot into the phone screen, shrinking and then hiding. */
function FlyingGlobe({ from }: { from: Vec3 }) {
  const root = useRef<Group>(null);
  const age = useRef(0);
  const point = useRef<Vec3>([0, 0, 0]);
  const start: Vec3 = [from[0], from[1] + 0.12 + GLOBE_R, from[2]];

  useFrame((_, rawDelta) => {
    const g = root.current;
    if (!g || !g.visible) return;
    age.current += clampDelta(rawDelta);
    const t = age.current / FLIGHT_S;
    if (t >= 1) {
      g.visible = false;
      return;
    }
    const k = easeInOutCubic(t);
    const p = arcPoint(start, PHONE_SCREEN, 1.4, k, point.current);
    g.position.set(p[0], p[1], p[2]);
    g.scale.setScalar(lerp(1, 0.15, k));
  });

  return (
    <group ref={root} position={start}>
      <mesh geometry={GEO.sphere} material={glass} scale={GLOBE_R} renderOrder={2} />
      <mesh geometry={GEO.sphere} material={MAT.redDeep} position={[0, -GLOBE_R * 0.8, 0]} scale={[0.2, 0.06, 0.2]} />
    </group>
  );
}

const SCREEN_W = 0.84;
const SCREEN_H = 1.62;
const BODY_H = 1.86;
const BODY_D = 0.18;
const SCREEN_OFF = new Color(PALETTE.ink);
const SCREEN_ON = new Color(PALETTE.snow);

interface PhoneProps {
  on: boolean;
  chat: ScenePlayer[];
  freshIds: Set<string>;
}

/** Giant ink phone facing +Z. The screen lights up once the group chat exists. */
function Phone({ on, chat, freshIds }: PhoneProps) {
  const runtime = useSceneRuntime();
  const material = useRef<MeshStandardMaterial>(null);
  const level = useRef(on ? 1 : 0);
  const bodyY = PHONE_SCREEN[1] - 0.05;
  const front = PHONE_POSITION[2] + BODY_D / 2;
  const shown = chat.slice(-MAX_AVATARS);
  const count = chat.length;

  useFrame((_, rawDelta) => {
    const m = material.current;
    if (!m) return;
    const target = on ? 1 : 0;
    level.current = runtime.reducedMotion ? target : damp(level.current, target, 7, rawDelta);
    m.color.lerpColors(SCREEN_OFF, SCREEN_ON, level.current);
    m.emissiveIntensity = level.current * 0.35;
    m.roughness = lerp(0.3, 0.9, level.current);
  });

  return (
    <group>
      {/* Low stand so the phone reads as propped up on the floor. */}
      <mesh geometry={GEO.box} material={MAT.line} position={[PHONE_POSITION[0], 0.25, PHONE_POSITION[2] - 0.05]} scale={[0.78, 0.36, 0.44]} />
      <RoundedBox
        args={[1.04, BODY_H, BODY_D]}
        radius={0.08}
        smoothness={4}
        position={[PHONE_POSITION[0], bodyY, PHONE_POSITION[2]]}
        material={MAT.ink}
      />
      <mesh position={[PHONE_SCREEN[0], PHONE_SCREEN[1], front + 0.002]}>
        <planeGeometry args={[SCREEN_W, SCREEN_H]} />
        <meshStandardMaterial ref={material} color={PALETTE.ink} emissive={PALETTE.snow} emissiveIntensity={0} metalness={0} />
      </mesh>
      {/* Speaker slot and home bar in red-deep for a little toy detail. */}
      <mesh geometry={GEO.box} material={MAT.redDeep} position={[PHONE_SCREEN[0], bodyY + BODY_H / 2 - 0.08, front + 0.004]} scale={[0.3, 0.035, 0.01]} />
      <Tag
        transform
        distanceFactor={1.09}
        position={[PHONE_SCREEN[0], PHONE_SCREEN[1], front + 0.012]}
      >
        <div className={on ? styles.screen : `${styles.screen} ${styles.screenOff}`} aria-hidden={!on}>
          <div className={styles.screenHeader}>
            <span>Group chat</span>
            <span className={styles.screenMeta}>
              <span className={styles.count}>{count}</span> {count === 1 ? "member" : "members"}
            </span>
          </div>
          <div className={styles.chatRows}>
            {shown.map((p) => (
              <span
                key={p.id}
                className={freshIds.has(p.id) ? `${styles.chatAvatar} ${styles.chatAvatarNew}` : styles.chatAvatar}
              >
                {p.initials}
              </span>
            ))}
          </div>
        </div>
      </Tag>
    </group>
  );
}
