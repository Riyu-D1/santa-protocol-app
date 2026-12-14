"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { MathUtils, Vector3 } from "three";
import { CAMERA_HOME, CAMERA_TARGET, LOBBY_CENTER } from "../scene/layout";
import { useSceneRuntime } from "../scene/runtime";

export interface CameraRigProps {
  /** True while a beat is playing; false drifts the camera back home. */
  followRef: { current: boolean };
  /** Shake trauma 0..1. Callers add to it on events; the rig decays it. */
  traumaRef: { current: number };
}

const LAMBDA = 1.5;
const TRAUMA_DECAY = 1.6;
const SHAKE_OFFSET = 0.09;
const SHAKE_ROLL = 0.008;

const home = new Vector3(...CAMERA_HOME);
const homeTarget = new Vector3(...CAMERA_TARGET);

/**
 * Eases the camera from CAMERA_HOME toward a framing that leans gently at runtime.focus, plus a
 * tiny trauma shake (shake = trauma^2, summed sines) on gift release and reveal.
 * reducedMotion: no follow, no shake.
 */
export function CameraRig({ followRef, traumaRef }: CameraRigProps) {
  const runtime = useSceneRuntime();
  const pos = useRef(new Vector3(...CAMERA_HOME));
  const target = useRef(new Vector3(...CAMERA_TARGET));
  const scratch = useRef({ pos: new Vector3(), target: new Vector3() });

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 1 / 20);
    const follow = followRef.current && !runtime.reducedMotion;
    const want = scratch.current;
    const focus = runtime.focus;

    // Composed shots. Active beats use a close theatre shot so a 1.72m elf fills roughly
    // 35–40% of the frame height; reveal/gather shots stay wide enough for the whole cast,
    // with extra distance in portrait where horizontal field of view is scarce.
    const aspect = state.viewport.aspect;
    const narrowZoom = aspect >= 1.3 ? 1 : Math.min(1.15, (1.3 / aspect) * 0.58);

    if (follow && runtime.focusMode === "actor") {
      const narrow = aspect < 1.3;
      const distance = narrow ? 8.1 : 5.35;
      want.target.set(focus.x, narrow ? 0.88 : 1.02, focus.z + 0.04);
      want.pos.set(focus.x + (narrow ? 0.04 : 0.48), narrow ? 2.85 : 2.38, focus.z + distance);
    } else if (follow && runtime.focusMode === "lobby") {
      // Joins are a two-part composition: Santa/the phone on the left and the player globes in the
      // lobby. Wide screens can hold both; portrait prioritises the joining players because they
      // are the changing subject, while the speech card still names Santa's action.
      const narrow = aspect < 1.3;
      const targetX = narrow ? LOBBY_CENTER[0] : focus.x;
      const targetZ = narrow ? LOBBY_CENTER[2] : focus.z;
      want.target.set(targetX, narrow ? 1.02 : 1.08, targetZ);
      want.pos.set(targetX + (narrow ? 0.05 : 0.25), narrow ? 3.35 : 3.05, targetZ + (narrow ? 9.8 : 8.2));
    } else if (follow && runtime.focusMode === "phone") {
      // Group creation is split between the giant phone at far left and the lobby globes at centre.
      // Portrait cannot honestly fit that six-metre horizontal spread, so it prioritises the phone:
      // the chat opening and the globes landing inside it are the irreversible part of the moment.
      const narrow = aspect < 1.3;
      if (narrow) {
        want.target.set(-5.15, 1.35, 2.3);
        want.pos.set(-5.0, 2.8, 9.3);
      } else {
        want.target.set(focus.x, 1.08, focus.z);
        want.pos.set(focus.x + 0.25, 3.05, focus.z + 8.2);
      }
    } else if (follow && runtime.focusMode === "gather") {
      // The finale is a composed wide shot, not a chase shot: centre the tree and gathering ring
      // with enough surrounding workshop that the elves read as a cast rather than a cropped crowd.
      const narrow = aspect < 1.3;
      want.target.set(focus.x, narrow ? 1.42 : 1.18, focus.z - 0.1);
      want.pos.set(focus.x + 0.15, narrow ? 3.8 : 3.3, narrow ? 12.5 : 9.6);
    } else {
      want.target.copy(homeTarget);
      want.target.y += (narrowZoom - 1) * 1.6;
      want.pos.set(home.x, home.y * (1 + (narrowZoom - 1) * 0.2), home.z * narrowZoom);
    }

    const p = pos.current;
    const tg = target.current;
    p.set(MathUtils.damp(p.x, want.pos.x, LAMBDA, dt), MathUtils.damp(p.y, want.pos.y, LAMBDA, dt), MathUtils.damp(p.z, want.pos.z, LAMBDA, dt));
    tg.set(MathUtils.damp(tg.x, want.target.x, LAMBDA, dt), MathUtils.damp(tg.y, want.target.y, LAMBDA, dt), MathUtils.damp(tg.z, want.target.z, LAMBDA, dt));

    // Trauma shake on top of the damped framing; never fed back into the damping.
    const trauma = runtime.reducedMotion ? 0 : traumaRef.current;
    traumaRef.current = Math.max(0, traumaRef.current - TRAUMA_DECAY * dt);
    const shake = trauma * trauma;
    const t = state.clock.elapsedTime;
    const sx = shake * SHAKE_OFFSET * (Math.sin(t * 31.7) + 0.5 * Math.sin(t * 57.1 + 1.3)) * 0.67;
    const sy = shake * SHAKE_OFFSET * (Math.sin(t * 27.3 + 2.1) + 0.5 * Math.sin(t * 49.9)) * 0.67;

    // Gentle drift: the frame breathes even between beats. Reduced motion freezes it. Amplitude
    // scales with aspect: ±0.6 world units is gentle on wide screens but huge in a narrow
    // portrait crop, where it would push the active group out of frame.
    const driftAmp = aspect >= 1.3 ? 0.22 : 0.08;
    const driftX = runtime.reducedMotion ? 0 : (Math.sin(t * 0.1) * 0.42 + Math.sin(t * 0.043 + 1.7) * 0.18) * driftAmp;
    const driftY = runtime.reducedMotion ? 0 : Math.sin(t * 0.083 + 0.6) * 0.16 * driftAmp;

    const camera = state.camera;
    camera.position.set(p.x + sx + driftX, p.y + sy + driftY, p.z);
    camera.lookAt(tg.x + sx * 0.3, tg.y + sy * 0.3, tg.z);
    camera.rotation.z += shake * SHAKE_ROLL * Math.sin(t * 23.3 + 0.7);
  });

  return null;
}
