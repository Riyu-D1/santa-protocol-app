import { createContext, createRef, useContext, type RefObject } from "react";
import { Vector3 } from "three";
import type { WorkshopAgentId } from "../../../_lib/workshop";
import { STATIONS, type BotState } from "./layout";

/**
 * Mutable per-frame state shared by scene parts. Never put this in React state.
 * Writers: Cast writes bots/botStates/focus; WorkshopScene writes gust on every beat;
 * Snow writes pointer. Readers may read anything.
 */
export interface SceneRuntime {
  /** Live world position of each bot (feet on the floor). */
  bots: Record<WorkshopAgentId, Vector3>;
  botStates: Record<WorkshopAgentId, BotState>;
  /** Gust envelope 0..1. Set to 1 on each live beat; Snow decays it. dir is a unit XZ vector. */
  gust: { value: number; dir: Vector3 };
  /** Cursor projected on the floor plane. active is false when the cursor left the canvas. */
  pointer: { world: Vector3; active: boolean };
  /** World point the camera should look at. CameraRig eases toward it. */
  focus: Vector3;
  /** Composition for the current focus: close actor, lobby, phone+lobby, gathering, or home stage. */
  focusMode: "actor" | "lobby" | "phone" | "gather" | "home";
  /** DOM element laid over the canvas. drei Html must use portal={runtime.overlay}. */
  overlay: RefObject<HTMLDivElement | null>;
  reducedMotion: boolean;
}

export function createRuntime(reducedMotion = false): SceneRuntime {
  const overlay = createRef<HTMLDivElement>();
  const bots = {} as Record<WorkshopAgentId, Vector3>;
  const botStates = {} as Record<WorkshopAgentId, BotState>;
  for (const station of Object.values(STATIONS)) {
    bots[station.id] = new Vector3(...station.workSpot);
    botStates[station.id] = "idle";
  }
  return {
    bots,
    botStates,
    gust: { value: 0, dir: new Vector3(1, 0, 0.2).normalize() },
    pointer: { world: new Vector3(0, 0, 0), active: false },
    focus: new Vector3(0, 1, -0.6),
    focusMode: "home",
    overlay,
    reducedMotion
  };
}

export const SceneRuntimeContext = createContext<SceneRuntime | null>(null);

export function useSceneRuntime(): SceneRuntime {
  const runtime = useContext(SceneRuntimeContext);
  if (!runtime) throw new Error("useSceneRuntime must be used inside WorkshopScene");
  return runtime;
}

/** Runtime is deliberately mutable per-frame scene state; this tiny writer keeps mutations explicit. */
export function setFocusMode(runtime: SceneRuntime, mode: SceneRuntime["focusMode"]): void {
  runtime.focusMode = mode;
}

/** Sends a gust through the snow for a new beat. Snow decays it. */
export function kickGust(runtime: SceneRuntime, seq: number): void {
  runtime.gust.value = 1;
  const angle = (seq * 2.399) % (Math.PI * 2);
  runtime.gust.dir.set(Math.cos(angle), 0, Math.sin(angle) * 0.4).normalize();
}

/** Points drei Html portals at the DOM overlay laid over the canvas. */
export function attachOverlay(runtime: SceneRuntime, element: HTMLDivElement | null): void {
  (runtime.overlay as { current: HTMLDivElement | null }).current = element;
}
