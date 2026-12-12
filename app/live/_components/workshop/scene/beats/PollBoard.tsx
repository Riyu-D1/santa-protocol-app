"use client";

import { useRef, useState, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group, Material } from "three";
import type { SceneBeat, SceneSnapshot } from "../../../../_lib/beats";
import { POLL_POSITION } from "../layout";
import { useSceneRuntime } from "../runtime";
import { capCount, clampDelta, easeInCubic, easeOutBack, squash } from "./motion";
import { GEO, MAT, Tag } from "./shared";
import styles from "./beats.module.css";

/**
 * Budget poll board: a standing board whose ledge holds one column of small gift blocks per option
 * (block count = votes, capped). The Html card above names the purpose and each option with its count.
 * Each option has a colour so the card rows match the columns.
 */

const MAX_OPTIONS = 4;
const MAX_BLOCKS = 10;
const BLOCK = 0.1;
const BOARD_W = 1.7;
const BOARD_H = 1.2;
const BOARD_Y = 1.1;
const LEDGE_Y = 0.55;
const LEDGE_Z = 0.16;
const POP_S = 0.5;
const DROP_S = 0.3;
const SQUASH_S = 0.16;
const DROP_H = 0.8;
const OPTION_MATS: Material[] = [MAT.red, MAT.ink, MAT.redDeep, MAT.line];
const SWATCH = ["#c8102e", "#111111", "#8e0b20", "#e4e1dd"];

export interface PollBoardProps {
  beat: SceneBeat | null;
  snapshot: SceneSnapshot;
}

export function PollBoard({ beat, snapshot }: PollBoardProps) {
  const runtime = useSceneRuntime();
  const poll = snapshot.poll;
  // Pop the board only when it first appears after mount during a budget beat.
  const [hadPoll] = useState(poll !== null);
  const popBoard = !hadPoll && beat?.kind === "budget" && !runtime.reducedMotion;
  if (!poll) return null;
  const options = poll.options.slice(0, MAX_OPTIONS);
  const k = options.length;

  return (
    <Board pop={popBoard}>
      {options.map((option, i) => (
        <Column
          key={option.id}
          votes={capCount(option.votes, MAX_BLOCKS)}
          material={OPTION_MATS[i] ?? MAT.red}
          x={(i - (k - 1) / 2) * Math.min(0.4, (BOARD_W - 0.3) / Math.max(1, k))}
        />
      ))}
      <Tag position={[0, BOARD_Y + BOARD_H / 2 + 0.55, 0]}>
        <div className={styles.poll}>
          <span className={styles.tagTitle}>{poll.purpose}</span>
          {options.map((option, i) => (
            <div key={option.id} className={styles.pollRow}>
              <span>
                <span
                  aria-hidden
                  style={{
                    display: "inline-block",
                    width: 8,
                    height: 8,
                    marginRight: 6,
                    borderRadius: 2,
                    background: SWATCH[i],
                    border: "1px solid #e4e1dd"
                  }}
                />
                {option.text}
              </span>
              <span className={styles.count}>{capCount(option.votes, Number.MAX_SAFE_INTEGER)}</span>
            </div>
          ))}
        </div>
      </Tag>
    </Board>
  );
}

function Board({ pop: popProp, children }: { pop: boolean; children: ReactNode }) {
  const root = useRef<Group>(null);
  // Decided once at mount so a later beat change never resets the scale prop.
  const [pop] = useState(popProp);
  const age = useRef(pop ? 0 : POP_S);

  useFrame((_, rawDelta) => {
    const g = root.current;
    if (!g || age.current >= POP_S) return;
    age.current += clampDelta(rawDelta);
    g.scale.setScalar(easeOutBack(age.current / POP_S, 1.8));
  });

  return (
    <group position={POLL_POSITION} scale={0.8}>
    <group ref={root} scale={pop ? 0 : 1}>
      {/* Legs, panel, red-deep top trim and the ledge the blocks stand on. */}
      <mesh geometry={GEO.box} material={MAT.ink} position={[-BOARD_W / 2 + 0.08, (BOARD_Y + BOARD_H / 2) / 2, -0.03]} scale={[0.05, BOARD_Y + BOARD_H / 2, 0.05]} />
      <mesh geometry={GEO.box} material={MAT.ink} position={[BOARD_W / 2 - 0.08, (BOARD_Y + BOARD_H / 2) / 2, -0.03]} scale={[0.05, BOARD_Y + BOARD_H / 2, 0.05]} />
      <mesh geometry={GEO.box} material={MAT.snow} position={[0, BOARD_Y, 0]} scale={[BOARD_W, BOARD_H, 0.05]} />
      <mesh geometry={GEO.box} material={MAT.redDeep} position={[0, BOARD_Y + BOARD_H / 2 + 0.03, 0]} scale={[BOARD_W + 0.06, 0.06, 0.08]} />
      <mesh geometry={GEO.box} material={MAT.paper} position={[0, LEDGE_Y - 0.02, LEDGE_Z / 2 + 0.02]} scale={[BOARD_W - 0.1, 0.04, LEDGE_Z]} />
      {children}
    </group>
    </group>
  );
}

function Column({ votes, material, x }: { votes: number; material: Material; x: number }) {
  // Blocks present on mount rest; new votes drop in, staggered within their batch.
  const [initial] = useState(votes);
  const [prev, setPrev] = useState({ votes, batchStart: votes });
  if (prev.votes !== votes) setPrev({ votes, batchStart: Math.min(prev.votes, votes) });
  return (
    <group position={[x, LEDGE_Y, LEDGE_Z / 2 + 0.02]}>
      {Array.from({ length: votes }, (_, i) => (
        <Block
          key={i}
          index={i}
          material={material}
          drop={i >= initial}
          delay={Math.max(0, i - prev.batchStart) * 0.08}
        />
      ))}
    </group>
  );
}

function Block({ index, material, drop, delay }: { index: number; material: Material; drop: boolean; delay: number }) {
  const runtime = useSceneRuntime();
  const root = useRef<Group>(null);
  const total = DROP_S + SQUASH_S;
  const age = useRef(drop && !runtime.reducedMotion ? -delay : total);
  const restY = index * BLOCK + BLOCK / 2;
  const turn = index % 2 === 0 ? 0 : 0.12;

  useFrame((_, rawDelta) => {
    const g = root.current;
    if (!g || age.current >= total) return;
    age.current += clampDelta(rawDelta);
    const t = age.current;
    if (t < 0) {
      g.visible = false;
      return;
    }
    g.visible = true;
    if (t < DROP_S) {
      g.position.y = restY + DROP_H * (1 - easeInCubic(t / DROP_S));
      g.scale.set(1, 1, 1);
      return;
    }
    // Land: squash then spring back, snapping to rest at the end.
    g.position.y = restY;
    const press = t >= total ? 0 : 1 - (t - DROP_S) / SQUASH_S;
    const [xz, y] = squash(press, 0.3);
    g.scale.set(xz, y, xz);
  });

  return (
    <group ref={root} position={[0, restY, 0]} rotation={[0, turn, 0]} visible={!drop || runtime.reducedMotion}>
      <mesh geometry={GEO.box} material={material} scale={BLOCK * 0.94} />
      <mesh geometry={GEO.box} material={MAT.snow} scale={[BLOCK * 0.2, BLOCK * 0.96, BLOCK * 0.96]} />
    </group>
  );
}
