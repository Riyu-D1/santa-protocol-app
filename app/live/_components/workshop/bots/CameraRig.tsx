"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { MathUtils, Vector3 } from "three";
import { CAMERA_HOME, CAMERA_TARGET } from "../scene/layout";
import { useSceneRuntime } from "../scene/runtime";

export interface CameraRigProps {
  /** True while a beat is playing; false drifts the camera back home. */
  followRef: { current: boolean };
  /** Shake trauma 0..1. Callers add to it on events; the rig decays it. */
  traumaRef: { current: number };
}

/** How far the look target leans toward runtime.focus. */
const LOOK_LEAN = 0.2;
/** How far the camera slides sideways with the focus. */
const SLIDE = 0.1;
/** Small push-in while following. */
const DOLLY = 0.6;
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

    if (follow) {
      want.target.copy(homeTarget).lerp(focus, LOOK_LEAN);
      want.target.y = MathUtils.lerp(homeTarget.y, focus.y, 0.2);
      want.pos.set(home.x + (focus.x - homeTarget.x) * SLIDE, home.y - DOLLY * 0.3, home.z - DOLLY);
    } else {
      want.target.copy(homeTarget);
      want.pos.copy(home);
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

    const camera = state.camera;
    camera.position.set(p.x + sx, p.y + sy, p.z);
    camera.lookAt(tg.x + sx * 0.3, tg.y + sy * 0.3, tg.z);
    camera.rotation.z += shake * SHAKE_ROLL * Math.sin(t * 23.3 + 0.7);
  });

  return null;
}
