"use client";

import { useEffect, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { Vector3, type Group } from "three";
import type { SceneBeat, SceneSnapshot } from "../../../_lib/beats";
import { workshopAgent, type WorkshopAgentId } from "../../../_lib/workshop";
import { CameraRig } from "../bots/CameraRig";
import { ElfBot } from "../bots/ElfBot";
import { createSample, GATHER_CENTER, homeOf, planBeat, sampleTrack, wrapAngle, type BotSample, type Plan, type Point } from "../bots/machine";
import styles from "../bots/bots.module.css";
import { CAMERA_TARGET, LOBBY_CENTER, STATION_ORDER, type BotState } from "./layout";
import { setFocusMode, useSceneRuntime, type SceneRuntime } from "./runtime";

export interface CastProps {
  beat: SceneBeat | null;
  snapshot: SceneSnapshot;
  /** Called when any bot enters or leaves the handoff state (true while a handoff is in progress). */
  onHandoff?: (active: boolean) => void;
}

/** The plan currently playing and the clock time it started at. */
interface PlanClock {
  plan: Plan;
  start: number;
}

/** Height of the speech bubble tail above the acting bot's feet. */
const BUBBLE_HEIGHT = 1.8;
const SANTA_BUBBLE_HEIGHT = 2.0;
/** Shake trauma (game-feel small tier). */
const RELEASE_TRAUMA = 0.16;
const REVEAL_TRAUMA = 0.22;

/**
 * The five ElfBots. Plans their choreography from the current beat, samples it every frame,
 * writes runtime.bots/botStates/focus, shows the speech bubble and mounts the CameraRig.
 */
export function Cast({ beat, snapshot, onHandoff }: CastProps) {
  const runtime = useSceneRuntime();
  const get = useThree((state) => state.get);
  const planRef = useRef<PlanClock | null>(null);
  const followRef = useRef(false);
  const traumaRef = useRef(0);
  const lastT = useRef(0);
  const handoffActive = useRef(false);
  const bubble = useRef<Group>(null);
  const bubbleCard = useRef<HTMLDivElement>(null);
  const bubbleVec = useRef(new Vector3());
  const onHandoffRef = useRef(onHandoff);
  const beatKindRef = useRef<string | null>(beat?.kind ?? null);
  const revealed = snapshot.revealed;
  const bubbleHeight = beat?.agent === "santa" ? SANTA_BUBBLE_HEIGHT : BUBBLE_HEIGHT;

  useEffect(() => {
    onHandoffRef.current = onHandoff;
  }, [onHandoff]);

  useEffect(() => {
    beatKindRef.current = beat?.kind ?? null;
  }, [beat?.kind]);

  // New beat (or reveal flag): plan from where the bots stand right now.
  useEffect(() => {
    const from: Partial<Record<WorkshopAgentId, Point>> = {};
    for (const agent of STATION_ORDER) from[agent] = { x: runtime.bots[agent].x, z: runtime.bots[agent].z };
    const plan = planBeat({ beat, revealed, from });
    planRef.current = { plan, start: get().clock.elapsedTime };
    lastT.current = 0;
    followRef.current = beat !== null || revealed;
    // Plan is keyed on the beat id; the beat object itself may be re-created by the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beat?.id, revealed, get, runtime]);

  // Never leave the composer stuck in "handoff" if the scene unmounts mid-handoff.
  useEffect(
    () => () => {
      if (handoffActive.current) onHandoffRef.current?.(false);
    },
    []
  );

  useFrame((state) => {
    const pc = planRef.current;
    if (!pc) return;
    const t = state.clock.elapsedTime - pc.start;
    const { plan } = pc;

    // Camera trauma on gift release and when the reveal celebration starts.
    const { release, celebrate } = plan.cues;
    if (release !== null && lastT.current < release && t >= release) traumaRef.current = Math.min(1, traumaRef.current + RELEASE_TRAUMA);
    if (celebrate !== null && lastT.current <= celebrate && t >= celebrate) {
      traumaRef.current = Math.min(1, traumaRef.current + REVEAL_TRAUMA);
      if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("workshop-celebrate"));
    }
    lastT.current = t;

    // Focus: the acting bot, the gathering ring at reveal, or home.
    if (plan.actor) {
      const p = runtime.bots[plan.actor];
      runtime.focus.set(p.x, 1, p.z);
      const joinBeat = beatKindRef.current === "join";
      const phoneBeat = beatKindRef.current === "group_created" || beatKindRef.current === "player_added";
      if (joinBeat || phoneBeat) runtime.focus.set((p.x + LOBBY_CENTER[0]) / 2, 1, (p.z + LOBBY_CENTER[2]) / 2);
      setFocusMode(runtime, phoneBeat ? "phone" : joinBeat ? "lobby" : "actor");
    } else if (plan.beatId !== null || revealed) {
      runtime.focus.set(GATHER_CENTER.x, 1, GATHER_CENTER.z);
      setFocusMode(runtime, "gather");
    } else {
      runtime.focus.set(...CAMERA_TARGET);
      setFocusMode(runtime, "home");
    }

    // Speech bubble follows the acting bot. The readable card is clamped into the viewport
    // safe area in screen space: the anchor stays world-accurate, the card slides inward.
    if (bubble.current && beat) {
      const p = runtime.bots[beat.agent];
      bubble.current.position.set(p.x, bubbleHeight, p.z);
      if (bubbleCard.current) {
        bubbleVec.current.set(p.x, bubbleHeight, p.z).project(state.camera);
        // Width-aware safe area: half the card plus padding must fit inside the viewport, so a
        // 240px bubble in a 390px viewport clamps the centre much harder than on desktop.
        const halfPx = bubbleCard.current.offsetWidth / 2 + 16;
        const halfNdc = halfPx / (state.size.width / 2);
        const over = halfNdc < 1 ? Math.abs(bubbleVec.current.x) + halfNdc - 1 : 0;
        if (over > 0) {
          const shiftPx = -Math.sign(bubbleVec.current.x) * over * (state.size.width / 2);
          // Keep the CSS vertical lift; overriding transform would drop it.
          bubbleCard.current.style.transform = `translateY(-50%) translateX(${shiftPx.toFixed(1)}px)`;
        } else {
          bubbleCard.current.style.transform = "";
        }
      }
    }

    // Report handoff only when it changes.
    let any = false;
    for (const agent of STATION_ORDER) if (runtime.botStates[agent] === "handoff") any = true;
    if (any !== handoffActive.current) {
      handoffActive.current = any;
      onHandoffRef.current?.(any);
    }
  });

  const speaker = beat ? workshopAgent(beat.agent) : null;
  // Start the bubble over the speaker so it never flashes at the origin before the first frame.
  const bubbleStart = beat ? runtime.bots[beat.agent] : null;

  return (
    <>
      {STATION_ORDER.map((agent) => (
        <CastBot key={agent} agent={agent} planRef={planRef} />
      ))}
      {beat && speaker && !revealed && (
        <group ref={bubble} position={[bubbleStart?.x ?? 0, bubbleHeight, bubbleStart?.z ?? 0]}>
          <Html portal={runtime.overlay as RefObject<HTMLElement>} center zIndexRange={[60, 40]} style={{ pointerEvents: "none" }}>
            <div className={styles.anchor} ref={bubbleCard}>
              <div key={beat.id} className={styles.bubble} data-testid="workshop-speech" role="status" aria-live="polite">
                <div className={styles.name}>
                  <span className={styles.dot} aria-hidden="true" />
                  {speaker.name}
                </div>
                <p className={styles.summary}>{beat.summary}</p>
              </div>
            </div>
          </Html>
        </group>
      )}
      <CameraRig followRef={followRef} traumaRef={traumaRef} />
    </>
  );
}

/** Cast is the runtime's bots/botStates writer (see runtime.ts). */
function publishBot(runtime: SceneRuntime, agent: WorkshopAgentId, s: BotSample): void {
  runtime.bots[agent].set(s.x, 0, s.z);
  runtime.botStates[agent] = s.state;
}

interface CastBotProps {
  agent: WorkshopAgentId;
  planRef: { current: PlanClock | null };
}

/** One bot: samples its track each frame, damps its yaw, and publishes its pose to the runtime. */
function CastBot({ agent, planRef }: CastBotProps) {
  const runtime = useSceneRuntime();
  const group = useRef<Group>(null);
  const stateRef = useRef<BotState>("idle");
  const carryingRef = useRef(false);
  const speedRef = useRef(0);
  const sample = useRef(createSample());
  const yaw = useRef<number | null>(null);
  const home = homeOf(agent);

  useFrame((state, rawDelta) => {
    const pc = planRef.current;
    const g = group.current;
    if (!pc || !g) return;
    const dt = Math.min(rawDelta, 1 / 20);
    const s = sampleTrack(pc.plan.tracks[agent], state.clock.elapsedTime - pc.start, sample.current);

    // Turn quickly into the walking direction, settle more gently when standing.
    const lambda = s.speed > 0.05 ? 9 : 5;
    const current = yaw.current ?? s.yaw;
    const next = current + wrapAngle(s.yaw - current) * (1 - Math.exp(-lambda * dt));
    yaw.current = next;

    g.position.set(s.x, 0, s.z);
    g.rotation.y = next;
    stateRef.current = s.state;
    carryingRef.current = s.carrying;
    speedRef.current = s.speed;
    publishBot(runtime, agent, s);
  });

  return (
    <group ref={group} position={[home.x, 0, home.z]}>
      <ElfBot agent={agent} stateRef={stateRef} carryingRef={carryingRef} speedRef={speedRef} />
    </group>
  );
}
