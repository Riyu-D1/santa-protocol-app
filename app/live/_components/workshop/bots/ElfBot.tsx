"use client";

import { useRef, useSyncExternalStore, type ReactElement } from "react";
import { useTexture } from "@react-three/drei";
import { useFrame, type ThreeElements } from "@react-three/fiber";
import { MathUtils, type Euler, type Group, type Mesh, type Vector3 } from "three";
import { BOT_AGENT_CONFIG, type BotAgent, type BotState } from "./config";
import {
  BOT_GEOMETRY,
  BOT_MATERIALS,
  dampAngle,
  getBotEyeMaterial,
  getBotTagMaterial,
  prepareTagTexture,
  wrapAngle
} from "./shared";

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

const SOCKET_POSITION = [0, -0.42, 0.025] as const;
const SOCKET_EXTENDED_POSITION = [0, -0.46, 0.1] as const;
const TAG_POSITION = [-0.135, 0.9, 0.218] as const;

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

function getReducedMotionSnapshot(): boolean {
  return getReducedMotionQuery()?.matches ?? false;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, getReducedMotionSnapshot, getReducedMotionServerSnapshot);
}

function dampRotation(
  rotation: Euler,
  x: number,
  y: number,
  z: number,
  lambda: number,
  delta: number,
  snap: boolean
): void {
  if (snap) {
    rotation.set(x, y, z);
    return;
  }
  rotation.x = dampAngle(rotation.x, x, lambda, delta);
  rotation.y = dampAngle(rotation.y, y, lambda, delta);
  rotation.z = dampAngle(rotation.z, z, lambda, delta);
}

function dampPosition(
  position: Vector3,
  x: number,
  y: number,
  z: number,
  lambda: number,
  delta: number,
  snap: boolean
): void {
  if (snap) {
    position.set(x, y, z);
    return;
  }
  position.x = MathUtils.damp(position.x, x, lambda, delta);
  position.y = MathUtils.damp(position.y, y, lambda, delta);
  position.z = MathUtils.damp(position.z, z, lambda, delta);
}

function dampScale(scale: Vector3, x: number, y: number, z: number, lambda: number, delta: number, snap: boolean): void {
  if (snap) {
    scale.set(x, y, z);
    return;
  }
  scale.x = MathUtils.damp(scale.x, x, lambda, delta);
  scale.y = MathUtils.damp(scale.y, y, lambda, delta);
  scale.z = MathUtils.damp(scale.z, z, lambda, delta);
}

export function ElfBot({
  agent,
  state = "idle",
  heading = 0,
  carryGift = false,
  phase = 0,
  stateRef,
  carryingRef,
  speedRef,
  ...groupProps
}: ElfBotProps): ReactElement {
  const config = BOT_AGENT_CONFIG[agent];
  const mount = config.accessoryMount;
  const reducedMotion = usePrefersReducedMotion();
  const tagTexture = useTexture(config.tagTexture, prepareTagTexture);
  const tagMaterial = getBotTagMaterial(agent, tagTexture);
  const eyeMaterial = getBotEyeMaterial(agent);

  const orientationRef = useRef<Group>(null);
  const motionRef = useRef<Group>(null);
  const headRef = useRef<Group>(null);
  const leftArmRef = useRef<Group>(null);
  const rightArmRef = useRef<Group>(null);
  const leftLegRef = useRef<Group>(null);
  const rightLegRef = useRef<Group>(null);
  const rightHandSocketRef = useRef<Group>(null);
  const eyesRef = useRef<Mesh>(null);
  const accessoryRef = useRef<Mesh>(null);
  const giftRef = useRef<Mesh>(null);
  const poseReadyRef = useRef(false);
  const celebrateSpinRef = useRef(0);
  const coinSpinRef = useRef(0);
  const walkPhaseRef = useRef(phase);

  const initialShowGift = carryGift || state === "handoff" || (agent === "santa" && state === "work");

  useFrame((frame, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const orientation = orientationRef.current;
    const motion = motionRef.current;
    const head = headRef.current;
    const leftArm = leftArmRef.current;
    const rightArm = rightArmRef.current;
    const leftLeg = leftLegRef.current;
    const rightLeg = rightLegRef.current;
    const socket = rightHandSocketRef.current;
    const eyes = eyesRef.current;
    const accessory = accessoryRef.current;
    if (!orientation || !motion || !head || !leftArm || !rightArm || !leftLeg || !rightLeg || !socket || !eyes) return;

    const firstPose = !poseReadyRef.current;
    const snap = reducedMotion || firstPose;
    const lambda = 11;
    const activeState = stateRef?.current ?? state;
    const visualState = activeState === "return" ? "walk" : activeState;
    const carrying = carryingRef?.current ?? carryGift;
    const showGift = carrying || activeState === "handoff" || (agent === "santa" && visualState === "work");
    const walkSpeed = visualState === "walk" ? Math.max(speedRef?.current ?? 1.35, 0.2) : 0;
    if (!reducedMotion && visualState === "walk") {
      walkPhaseRef.current += delta * (3.1 + walkSpeed * 2.7);
    }
    const time = frame.clock.elapsedTime + phase;
    const poseTime = reducedMotion ? 0.85 + phase * 0.12 : time;
    const stride = Math.sin(reducedMotion ? 1.1 + phase * 0.2 : walkPhaseRef.current);
    const slow = Math.sin(poseTime * 1.8);

    let bobY = 0;
    let bobRotX = 0;
    let bobRotZ = 0;
    let scaleY = 1;
    let headX = 0;
    let headY = 0;
    let headZ = slow * 0.018;
    let leftArmX = 0;
    const leftArmY = 0;
    let leftArmZ = -0.1;
    let rightArmX = 0;
    const rightArmY = 0;
    let rightArmZ = 0.1;
    let leftLegX = 0;
    let leftLegZ = -0.025;
    let rightLegX = 0;
    let rightLegZ = 0.025;
    let socketY: number = SOCKET_POSITION[1];
    let socketZ: number = SOCKET_POSITION[2];
    const accessoryX = mount.rotation[0];
    let accessoryY = mount.rotation[1];
    let accessoryZ = mount.rotation[2];
    let accessoryPositionY = mount.position[1];
    let accessoryScale = mount.scale;

    if (visualState === "idle") {
      bobY = slow * 0.018;
      bobRotZ = Math.sin(poseTime * 1.15) * 0.008;
      scaleY = 1 + slow * 0.006;
      leftArmX = Math.sin(poseTime * 1.35) * 0.025;
      rightArmX = -Math.sin(poseTime * 1.35) * 0.025;
    } else if (visualState === "walk") {
      bobY = Math.abs(stride) * 0.04;
      bobRotX = 0.035;
      bobRotZ = stride * 0.018;
      scaleY = 1 + Math.abs(stride) * 0.012;
      headX = 0.035;
      headZ = stride * 0.018;
      leftLegX = stride * 0.58;
      rightLegX = -stride * 0.58;
      leftArmX = -stride * 0.48;
      rightArmX = stride * 0.48;
      leftArmZ = -0.13;
      rightArmZ = 0.13;
    } else if (visualState === "work") {
      bobY = Math.sin(poseTime * 2.1) * 0.012;
      headX = 0.025;

      if (agent === "santa") {
        const lift = (Math.sin(poseTime * 2.7) + 1) * 0.5;
        const reach = -0.48 - lift * 1.08;
        const spread = 0.35 + lift * 1.45;
        leftArmX = reach;
        rightArmX = reach;
        leftArmZ = -spread;
        rightArmZ = spread;
        headX = -0.03 + lift * 0.07;
        accessoryPositionY += lift * 0.035;
        accessoryZ += Math.sin(poseTime * 2.7) * 0.045;
      } else if (agent === "interviewer") {
        const scribble = Math.sin(poseTime * 9);
        leftArmX = -0.9;
        leftArmZ = 0.55;
        rightArmX = -0.78 + scribble * 0.07;
        rightArmZ = -0.48 + Math.sin(poseTime * 9 + 1.2) * 0.07;
        headX = 0.14;
        headY = -0.08;
        accessoryZ += Math.sin(poseTime * 2.2) * 0.015;
      } else if (agent === "giftscout") {
        const scan = Math.sin(poseTime * 2.35);
        headY = scan * 0.28;
        headZ = scan * 0.08;
        headX = 0.02;
        rightArmX = -0.3;
        rightArmZ = 0.62;
        leftArmX = 0.1;
        accessoryY += scan * 0.28;
        accessoryZ += scan * 0.3;
      } else if (agent === "matchmaker") {
        const pulse = (Math.sin(poseTime * 4.2) + 1) * 0.5;
        leftArmX = -0.55;
        rightArmX = -0.55;
        leftArmZ = 0.62;
        rightArmZ = -0.62;
        headZ = Math.sin(poseTime * 2.1) * 0.035;
        accessoryScale = mount.scale * (1 + pulse * 0.2);
      } else if (agent === "treasurer") {
        rightArmX = -0.82 + Math.sin(poseTime * 3.1) * 0.035;
        rightArmZ = 0.72 + Math.sin(poseTime * 3.1 + 0.6) * 0.05;
        leftArmX = 0.12;
        headX = 0.06;
      }
    } else if (visualState === "handoff") {
      bobY = 0.012;
      bobRotX = 0.025;
      headX = -0.075;
      headY = 0.045;
      rightArmX = -1.95;
      rightArmZ = 0.42;
      leftArmX = 0.22;
      leftArmZ = -0.13;
      socketY = SOCKET_EXTENDED_POSITION[1];
      socketZ = SOCKET_EXTENDED_POSITION[2];
    } else if (visualState === "celebrate") {
      const jumpWave = reducedMotion ? 0.55 : Math.abs(Math.sin(time * 3.4));
      bobY = Math.pow(jumpWave, 1.25) * 0.25;
      scaleY = 0.975 + jumpWave * 0.05;
      headX = -0.1;
      leftArmX = -0.22;
      rightArmX = -0.22;
      leftArmZ = -2.48;
      rightArmZ = 2.48;
      leftLegZ = -0.11;
      rightLegZ = 0.11;
    }

    if (visualState === "celebrate") {
      celebrateSpinRef.current = reducedMotion ? 0.65 : wrapAngle(celebrateSpinRef.current + delta * 4.8);
    } else {
      celebrateSpinRef.current = reducedMotion ? 0 : dampAngle(celebrateSpinRef.current, 0, 5, delta);
    }

    if (agent === "treasurer" && visualState === "work") {
      coinSpinRef.current = reducedMotion ? 0.85 : wrapAngle(coinSpinRef.current + delta * 5.6);
    } else {
      coinSpinRef.current = reducedMotion ? 0 : dampAngle(coinSpinRef.current, 0, 4.5, delta);
    }
    if (agent === "treasurer") accessoryY += coinSpinRef.current;

    const orientationTarget = (visualState === "walk" ? heading : 0) + celebrateSpinRef.current;
    if (snap) {
      orientation.rotation.y = orientationTarget;
      motion.position.y = bobY;
    } else {
      orientation.rotation.y = dampAngle(orientation.rotation.y, orientationTarget, 7, delta);
      motion.position.y = MathUtils.damp(motion.position.y, bobY, 9, delta);
    }

    dampRotation(motion.rotation, bobRotX, 0, bobRotZ, lambda, delta, snap);
    const scaleXZ = 1 - (scaleY - 1) * 0.45;
    dampScale(motion.scale, scaleXZ, scaleY, scaleXZ, lambda, delta, snap);
    dampRotation(head.rotation, headX, headY, headZ, lambda, delta, snap);
    dampRotation(leftArm.rotation, leftArmX, leftArmY, leftArmZ, lambda, delta, snap);
    dampRotation(rightArm.rotation, rightArmX, rightArmY, rightArmZ, lambda, delta, snap);
    dampRotation(leftLeg.rotation, leftLegX, 0, leftLegZ, lambda, delta, snap);
    dampRotation(rightLeg.rotation, rightLegX, 0, rightLegZ, lambda, delta, snap);
    dampPosition(socket.position, SOCKET_POSITION[0], socketY, socketZ, lambda, delta, snap);

    let eyeOpen = 1;
    if (!reducedMotion) {
      const blinkPosition = MathUtils.euclideanModulo(time * 0.32, 1);
      if (blinkPosition > 0.9) {
        const blinkT = (blinkPosition - 0.9) / 0.1;
        eyeOpen = 0.16 + 0.84 * Math.abs(Math.cos(blinkT * Math.PI));
      }
    }
    if (snap) {
      eyes.scale.set(1, eyeOpen, 1);
    } else {
      eyes.scale.y = MathUtils.damp(eyes.scale.y, eyeOpen, 22, delta);
    }

    if (accessory) {
      dampPosition(
        accessory.position,
        mount.position[0],
        accessoryPositionY,
        mount.position[2],
        lambda,
        delta,
        snap
      );
      dampRotation(accessory.rotation, accessoryX, accessoryY, accessoryZ, lambda, delta, snap);
      dampScale(accessory.scale, accessoryScale, accessoryScale, accessoryScale, lambda, delta, snap);
    }

    const gift = giftRef.current;
    if (gift) {
      gift.visible = showGift;
      const giftTurn = visualState === "handoff" ? 0.2 + Math.sin(poseTime * 2.4) * 0.07 : 0.2;
      gift.rotation.y = snap ? giftTurn : dampAngle(gift.rotation.y, giftTurn, 8, delta);
    }

    poseReadyRef.current = true;
  });

  const accessoryMesh = (
    <mesh
      ref={accessoryRef}
      name={`${agent}Accessory`}
      geometry={BOT_GEOMETRY.accessories[agent]}
      material={BOT_MATERIALS.accessory}
      position={mount.position}
      rotation={mount.rotation}
      scale={mount.scale}
    />
  );

  return (
    <group {...groupProps}>
      <group ref={orientationRef} name="elfOrientation">
        <group ref={motionRef} name="elfMotion">
          <group ref={leftLegRef} name="leftLeg" position={[-0.155, 0.46, 0]} rotation={[0, 0, -0.025]}>
            <mesh name="leftLegCapsule" geometry={BOT_GEOMETRY.leg} material={BOT_MATERIALS.shell} position={[0, -0.18, 0]} />
          </group>
          <group ref={rightLegRef} name="rightLeg" position={[0.155, 0.46, 0]} rotation={[0, 0, 0.025]}>
            <mesh name="rightLegCapsule" geometry={BOT_GEOMETRY.leg} material={BOT_MATERIALS.shell} position={[0, -0.18, 0]} />
          </group>

          <mesh name="body" geometry={BOT_GEOMETRY.body} material={BOT_MATERIALS.shell} position={[0, 0.75, 0]} />
          <mesh name="chestNameTag" geometry={BOT_GEOMETRY.tag} material={tagMaterial} position={TAG_POSITION} />
          {mount.parent === "torso" ? accessoryMesh : null}

          <group ref={headRef} name="head" position={[0, 1.23, 0]}>
            <mesh
              name="headShell"
              geometry={BOT_GEOMETRY.unitSphere}
              material={BOT_MATERIALS.shell}
              scale={[0.35, 0.31, 0.32]}
            />
            <mesh
              name="visor"
              geometry={BOT_GEOMETRY.unitSphere}
              material={BOT_MATERIALS.visor}
              position={[0, 0.025, 0.275]}
              scale={[0.225, 0.105, 0.05]}
            />
            <mesh
              ref={eyesRef}
              name="eyes"
              geometry={BOT_GEOMETRY.eyes}
              material={eyeMaterial}
              position={[0, 0.04, 0.304]}
            />
            {mount.parent === "head" ? accessoryMesh : null}
          </group>

          <group ref={leftArmRef} name="leftArm" position={[-0.39, 0.96, 0]} rotation={[0, 0, -0.1]}>
            <mesh name="leftArmCapsule" geometry={BOT_GEOMETRY.arm} material={BOT_MATERIALS.shell} position={[0, -0.19, 0]} />
          </group>
          <group ref={rightArmRef} name="rightArm" position={[0.39, 0.96, 0]} rotation={[0, 0, 0.1]}>
            <mesh name="rightArmCapsule" geometry={BOT_GEOMETRY.arm} material={BOT_MATERIALS.shell} position={[0, -0.19, 0]} />
            <group ref={rightHandSocketRef} name="rightHandSocket" position={SOCKET_POSITION}>
              {mount.parent === "rightHandSocket" ? accessoryMesh : null}
              <mesh
                ref={giftRef}
                name="gift"
                geometry={BOT_GEOMETRY.gift}
                material={BOT_MATERIALS.accessory}
                position={[-0.025, -0.025, 0.035]}
                rotation={[0.12, 0.2, -0.08]}
                visible={initialShowGift}
              />
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}
