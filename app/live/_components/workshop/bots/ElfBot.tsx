"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { Billboard } from "@react-three/drei";
import { useFrame, type ThreeElements } from "@react-three/fiber";
import { LoopRepeat, Matrix4, Vector3, type AnimationAction, type Bone, type Group, type Object3D } from "three";
import { Robot, ROBOT_HEIGHT, type RobotAction } from "../models/Robot";
import { BOT_AGENT_CONFIG, type BotAgent, type BotState } from "./config";
import { getBotTagTexture } from "./shared";

export type { BotAgent, BotState } from "./config";

export type ElfBotState = BotState | "return";

type ThreeGroupProps = ThreeElements["group"];

export interface ElfBotProps extends ThreeGroupProps {
  agent: BotAgent;
  state?: ElfBotState;
  heading?: number;
  carryGift?: boolean;
  phase?: number;
  stateRef?: { current: ElfBotState };
  carryingRef?: { current: boolean };
  speedRef?: { current: number };
}

/** Rendered bot height in world units; the rigged model is ROBOT_HEIGHT units tall. */
const BOT_HEIGHT = 1.72;
const BOT_SCALE = BOT_HEIGHT / ROBOT_HEIGHT;
/** Crossfade length between clips, in seconds. */
const FADE = 0.28;

type ReducedMotionListener = () => void;

const reducedMotionListeners = new Set<ReducedMotionListener>();
let reducedMotionQuery: MediaQueryList | null = null;

function notifyReducedMotionListeners(): void {
  for (const listener of reducedMotionListeners) listener();
}

function getReducedMotionQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  if (!reducedMotionQuery) {
    reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionQuery.addEventListener("change", notifyReducedMotionListeners);
  }
  return reducedMotionQuery;
}

function subscribeReducedMotion(listener: ReducedMotionListener): () => void {
  getReducedMotionQuery();
  reducedMotionListeners.add(listener);
  return () => {
    reducedMotionListeners.delete(listener);
  };
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => getReducedMotionQuery()?.matches ?? false,
    () => false
  );
}

/** machine state -> robot clip. work has no exact clip; Punch at half speed reads as busy hands. */
function clipFor(state: ElfBotState, agent: BotAgent): RobotAction {
  switch (state) {
    case "walk":
    case "return":
      return "Walking";
    case "work":
      return "Punch";
    case "handoff":
      return "Wave";
    case "celebrate":
      return agent === "santa" || agent === "treasurer" ? "Jump" : "Dance";
    default:
      return "Idle";
  }
}

function baseTimeScale(clip: RobotAction): number {
  if (clip === "Punch") return 0.55;
  if (clip === "Dance") return 1.05;
  return 1;
}

type Actions = Partial<Record<RobotAction, AnimationAction | null>>;

/** Santa hat: white brim, red cone flopped sideways, white pompom. Model units, bone space. */
function SantaHat({ color = "#c8102e", flop = 1 }: { color?: string; flop?: 1 | -1 }) {
  return (
    <group position={[0, 1.28, 0.1]} rotation={[0.08, 0, flop * -0.3]}>
      <mesh castShadow position={[0, 0.02, 0]}>
        <torusGeometry args={[0.72, 0.2, 10, 20]} />
        <meshStandardMaterial color="#f8f8f4" roughness={0.9} />
      </mesh>
      <mesh castShadow position={[flop * 0.12, 0.72, 0]} rotation={[0, 0, flop * -0.18]}>
        <coneGeometry args={[0.76, 1.35, 14]} />
        <meshStandardMaterial color={color} roughness={0.82} />
      </mesh>
      <mesh castShadow position={[flop * 0.42, 1.34, 0]}>
        <sphereGeometry args={[0.2, 10, 8]} />
        <meshStandardMaterial color="#f8f8f4" roughness={0.9} />
      </mesh>
    </group>
  );
}

/** Treasurer's top hat. */
function TopHat() {
  return (
    <group position={[0, 1.3, 0.06]}>
      <mesh castShadow position={[0, 0.02, 0]}>
        <cylinderGeometry args={[0.85, 0.85, 0.07, 20]} />
        <meshStandardMaterial color="#3a2f22" roughness={0.7} />
      </mesh>
      <mesh castShadow position={[0, 0.44, 0]}>
        <cylinderGeometry args={[0.52, 0.57, 0.82, 20]} />
        <meshStandardMaterial color="#4a3d2a" roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.18, 0]}>
        <cylinderGeometry args={[0.56, 0.58, 0.14, 20]} />
        <meshStandardMaterial color="#c8102e" roughness={0.8} />
      </mesh>
    </group>
  );
}

/** Scarf ring around the neck, in head-bone space just below the head. */
function Scarf({ color }: { color: string }) {
  return (
    <group position={[0, -0.3, 0.05]}>
      <mesh castShadow rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.52, 0.16, 10, 18]} />
        <meshStandardMaterial color={color} roughness={0.88} />
      </mesh>
      <mesh castShadow position={[0.14, -0.55, 0.48]} rotation={[0.15, 0, 0.06]}>
        <boxGeometry args={[0.28, 0.7, 0.08]} />
        <meshStandardMaterial color={color} roughness={0.88} />
      </mesh>
    </group>
  );
}

/** The carried gift: red box, paper ribbon, in palm-bone space. */
function Gift() {
  return (
    <group position={[0, 0.32, 0]} rotation={[0.3, 0, 0]}>
      <mesh castShadow>
        <boxGeometry args={[0.72, 0.55, 0.6]} />
        <meshStandardMaterial color="#c8102e" roughness={0.8} />
      </mesh>
      <mesh>
        <boxGeometry args={[0.15, 0.56, 0.61]} />
        <meshStandardMaterial color="#f8f8f4" roughness={0.85} />
      </mesh>
      <mesh>
        <boxGeometry args={[0.73, 0.13, 0.61]} />
        <meshStandardMaterial color="#f8f8f4" roughness={0.85} />
      </mesh>
    </group>
  );
}

const boneMatrix = new Matrix4();
const parentInverse = new Matrix4();
const boneScale = new Vector3();

function findBoneIn(root: Object3D, name: string): Object3D | null {
  let found: Object3D | null = null;
  root.traverse((object) => {
    if (found) return;
    if ((object as Bone).isBone && object.name === name) found = object;
  });
  return found;
}

/**
 * Copies a bone's world position and rotation into a plain group each frame, dropping the bone's
 * inherited scale. Children are authored in model units and rescaled by BOT_SCALE so hats and
 * props keep the robot's proportions without inheriting armature scale weirdness.
 */
function BoneProp({ bone, children }: { bone: Object3D | null; children: ReactNode }) {
  const ref = useRef<Group>(null);

  useFrame(() => {
    const group = ref.current;
    if (!bone || !group || !group.parent) return;
    bone.updateWorldMatrix(true, false);
    group.parent.updateWorldMatrix(true, false);
    boneMatrix.copy(bone.matrixWorld);
    parentInverse.copy(group.parent.matrixWorld).invert();
    boneMatrix.premultiply(parentInverse);
    boneMatrix.decompose(group.position, group.quaternion, boneScale);
    // Hats stay upright: copying only the position keeps them readable through every clip.
    group.quaternion.identity();
  });

  return (
    <group ref={ref}>
      <group scale={BOT_SCALE}>{children}</group>
    </group>
  );
}

/**
 * One agent on the floor: the rigged CC0 robot cloned per agent, palette-tinted with a matte
 * finish, wearing its Christmas hat/scarf and a floating name tag. Reads the machine state from
 * refs every frame and cross-fades between the model's clips.
 */
export function ElfBot({
  agent,
  state = "idle",
  carryGift = false,
  stateRef,
  carryingRef,
  speedRef,
  ...groupProps
}: ElfBotProps): ReactElement {
  const config = BOT_AGENT_CONFIG[agent];
  const reducedMotion = usePrefersReducedMotion();
  const actionsRef = useRef<Actions>({});
  const currentClipRef = useRef<RobotAction | null>(null);
  const giftRef = useRef<Group>(null);
  const tagRef = useRef<Group>(null);
  const bodyRef = useRef<Group>(null);
  const [headBone, setHeadBone] = useState<Object3D | null>(null);
  const [handBone, setHandBone] = useState<Object3D | null>(null);
  const tagTexture = getBotTagTexture(agent);

  const onActions = useCallback((actions: Actions) => {
    actionsRef.current = actions;
    currentClipRef.current = null;
  }, []);

  // Find the attachment bones once the cloned skeleton has mounted.
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const frame = window.requestAnimationFrame(() => {
      setHeadBone(findBoneIn(body, "Head"));
      setHandBone(findBoneIn(body, "Palm1.R") ?? findBoneIn(body, "Hand.R"));
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // Start the Idle clip as soon as the mixer exists, so there is never a T-pose frame.
  useEffect(() => {
    const idle = actionsRef.current.Idle;
    if (!idle || currentClipRef.current) return;
    idle.play();
    currentClipRef.current = "Idle";
  });

  useFrame(() => {
    const actions = actionsRef.current;
    const activeState = stateRef?.current ?? state;
    const target = clipFor(activeState, agent);

    if (target !== currentClipRef.current) {
      const next = actions[target];
      if (next) {
        const prev = currentClipRef.current ? actions[currentClipRef.current] : null;
        next.reset();
        next.enabled = true;
        next.setLoop(LoopRepeat, Infinity);
        if (reducedMotion) {
          next.time = 0.45;
          next.timeScale = 0;
        } else {
          next.timeScale = baseTimeScale(target);
        }
        if (prev && prev !== next) {
          // three.js AnimationAction is a mutable object owned by the mixer, not React state.
          // eslint-disable-next-line react-hooks/immutability
          prev.enabled = true;
          next.crossFadeFrom(prev, FADE, false);
        }
        next.play();
        currentClipRef.current = target;
      }
    }

    // Walking pace follows the machine's ground speed.
    if (!reducedMotion && currentClipRef.current === "Walking") {
      const walking = actions.Walking;
      if (walking) {
        const speed = Math.max(speedRef?.current ?? 1.35, 0.2);
        walking.timeScale = Math.min(2.2, Math.max(0.6, speed / 1.6));
      }
    }

    const gift = giftRef.current;
    if (gift) {
      const show = (carryingRef?.current ?? carryGift) || activeState === "handoff" || activeState === "celebrate";
      gift.visible = show;
    }
    if (tagRef.current) tagRef.current.visible = activeState !== "celebrate";
  });

  return (
    <group {...groupProps}>
      <group ref={bodyRef}>
        <Robot tint={config.tint} onActions={onActions} scale={BOT_SCALE}>
          {tagTexture ? (
            <Billboard ref={tagRef} position={[0, ROBOT_HEIGHT + 0.75, 0]}>
              <mesh>
                <planeGeometry args={[2.5, 0.69]} />
                <meshBasicMaterial map={tagTexture} transparent toneMapped={false} depthWrite={false} />
              </mesh>
            </Billboard>
          ) : null}
        </Robot>
      </group>
      <BoneProp bone={headBone}>
        {config.hat === "santa" ? <SantaHat /> : null}
        {config.hat === "elf" ? <SantaHat color="#1f7a4d" flop={agent === "giftscout" ? -1 : 1} /> : null}
        {config.hat === "top" ? <TopHat /> : null}
        {config.scarf ? <Scarf color={config.scarf} /> : null}
      </BoneProp>
      <BoneProp bone={handBone}>
        <group ref={giftRef} visible={carryGift}>
          <Gift />
        </group>
      </BoneProp>
    </group>
  );
}
