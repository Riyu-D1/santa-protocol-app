"use client";

import dynamic from "next/dynamic";
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  isLobbyState,
  SCENE_BEAT_MS,
  sceneBeats,
  sceneSnapshot,
  TIMELINE_BEAT_MS,
  type SceneBeat,
  type SceneSnapshot
} from "../../_lib/beats";
import type { PublicLiveView } from "../../_lib/public-view";
import { workshopAgent, workshopPresentation, type WorkshopPresentation } from "../../_lib/workshop";
import { SideCard } from "./SideCard";
import { Workshop2D } from "./Workshop2D";
import type { WorkshopSceneProps } from "./WorkshopScene";
import styles from "./workshop.module.css";

/** Wait before the first beat, so the stage settles before anything moves. */
const FIRST_BEAT_MS = 500;
/** How long the 2D stage shows the carried gift on a handoff. */
const HANDOFF_2D_MS = 450;
/** Time the elves get to leave the tree before a replayed reveal gathers them again. */
const REVEAL_RESET_MS = 1800;

function ScenePlaceholder() {
  return (
    <div className={styles.placeholder}>
      <p>Opening the workshop</p>
    </div>
  );
}

// three.js stays in this async chunk. The wrapper reports when the scene has mounted,
// so beats do not play behind the placeholder.
const LoadedScene = dynamic(
  () =>
    import("./WorkshopScene").then((mod) => {
      const Scene = mod.default;
      function ReadyScene({ onReady, ...props }: WorkshopSceneProps & { onReady: () => void }) {
        useEffect(() => {
          onReady();
        }, [onReady]);
        return <Scene {...props} />;
      }
      return ReadyScene;
    }),
  { ssr: false, loading: () => <ScenePlaceholder /> }
);

class SceneBoundary extends Component<{ children: ReactNode; onFail: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(): void {
    this.props.onFail();
  }

  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

/** Same JSON, same object: SSE sends a fresh view every 2s and the scene should not restart a beat for it. */
function useStable<T>(value: T): T {
  const key = JSON.stringify(value);
  return useMemo(() => JSON.parse(key) as T, [key]);
}

export function ElfWorkshop({
  view,
  lobbyPreview = false,
  children
}: {
  view: PublicLiveView;
  lobbyPreview?: boolean;
  /** Floating moments placed over the stage by the page (e.g. the Guardian block toast). */
  children?: ReactNode;
}) {
  const lobby = lobbyPreview || isLobbyState(view.game.state);
  // In the lobby only joins play, and nothing past the lobby is shown.
  const sceneView = useMemo<PublicLiveView>(
    () =>
      lobby
        ? {
            ...view,
            game: { ...view.game, state: lobbyPreview ? "OPEN" : view.game.state },
            revealed: false,
            pairs: null
          }
        : view,
    [lobby, lobbyPreview, view]
  );
  const events = lobby ? view.workshop.filter((event) => event.kind === "join") : view.workshop;
  const beats = useStable<SceneBeat[]>(sceneBeats(events, sceneView));

  const [presentation, setPresentation] = useState<WorkshopPresentation | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [playedIds, setPlayedIds] = useState<string[]>([]);
  const [sceneHandoff, setSceneHandoff] = useState(false);
  const [flatHandoff, setFlatHandoff] = useState(false);
  const [resettingReveal, setResettingReveal] = useState(false);
  const sceneFailed = useRef(false);
  const lastBeatAt = useRef(0);

  useEffect(() => {
    const apply = () => {
      const next = workshopPresentation();
      setPresentation(next === "scene" && sceneFailed.current ? "timeline" : next);
    };
    apply();
    const narrow = window.matchMedia("(max-width: 767px)");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    narrow.addEventListener("change", apply);
    reduce.addEventListener("change", apply);
    return () => {
      narrow.removeEventListener("change", apply);
      reduce.removeEventListener("change", apply);
    };
  }, []);

  const playedSet = useMemo(() => new Set(playedIds), [playedIds]);
  const played = useMemo(() => beats.filter((beat) => playedSet.has(beat.id)), [beats, playedSet]);
  const currentId = playedIds.at(-1) ?? null;
  const current = beats.find((beat) => beat.id === currentId) ?? null;

  // Plays one beat at a time. New beats from SSE queue behind the current one.
  useEffect(() => {
    if (!presentation) return;
    if (presentation === "scene" && !sceneReady) return;
    const next = beats.find((beat) => !playedSet.has(beat.id));
    if (!next) return;
    if (next.kind === "reveal" && resettingReveal) return;
    if (presentation === "still") {
      const timer = window.setTimeout(() => setPlayedIds(beats.map((beat) => beat.id)), 0);
      return () => window.clearTimeout(timer);
    }
    const hold = current ? (presentation === "scene" ? SCENE_BEAT_MS[current.kind] : TIMELINE_BEAT_MS) : FIRST_BEAT_MS;
    const wait = current ? Math.max(0, hold - (performance.now() - lastBeatAt.current)) : hold;
    const timer = window.setTimeout(() => {
      lastBeatAt.current = performance.now();
      setPlayedIds((ids) => (ids.includes(next.id) ? ids : [...ids, next.id]));
      if (presentation === "timeline" && next.handoffFrom) setFlatHandoff(true);
    }, wait);
    return () => window.clearTimeout(timer);
  }, [beats, playedSet, current, presentation, sceneReady, resettingReveal]);

  useEffect(() => {
    if (!resettingReveal) return;
    const timer = window.setTimeout(() => setResettingReveal(false), presentation === "scene" ? REVEAL_RESET_MS : 400);
    return () => window.clearTimeout(timer);
  }, [resettingReveal, presentation]);

  useEffect(() => {
    if (!flatHandoff) return;
    const timer = window.setTimeout(() => setFlatHandoff(false), HANDOFF_2D_MS);
    return () => window.clearTimeout(timer);
  }, [flatHandoff]);

  const snapshot = useStable<SceneSnapshot>(sceneSnapshot(sceneView, played));
  const onReady = useCallback(() => setSceneReady(true), []);
  const onHandoff = useCallback((active: boolean) => setSceneHandoff(active), []);
  const replayReveal = useCallback(() => {
    setResettingReveal(true);
    setPlayedIds((ids) => ids.filter((id) => id !== "reveal"));
  }, []);
  const onFail = useCallback(() => {
    sceneFailed.current = true;
    setSceneHandoff(false);
    setPresentation("timeline");
  }, []);

  const mode = presentation ?? "loading";
  // A scene handoff is a whole choreographed beat: pickup, walk, exchange and set-down.
  // Keep the public stage marker on for the beat so slow software-GL frames cannot skip
  // the sub-second instant when both bots are in the exact "handoff" pose.
  const handoff = presentation === "scene" ? sceneHandoff || Boolean(current?.handoffFrom) : presentation === "timeline" && flatHandoff;
  const demo = view.mock || view.game.isDemo;
  const joined = view.players.filter((player) => player.state !== "LEFT");
  const activeBeat = resettingReveal ? null : current;
  const speaker = activeBeat ? workshopAgent(activeBeat.agent) : null;
  const caption = activeBeat && speaker ? `${speaker.name}: ${activeBeat.summary}` : "";

  return (
    <div className={styles.workshop} data-testid="elf-workshop">
      <section
        className={styles.stage}
        aria-label={`Elf workshop. ${snapshot.phase}.`}
        data-testid="workshop-stage"
        data-mode={mode}
        data-played={played.length}
        data-total={beats.length}
        data-kind={activeBeat?.kind ?? ""}
        data-handoff={handoff ? "true" : "false"}
      >
        {presentation === "scene" ? (
          <SceneBoundary onFail={onFail}>
            <div className={styles.canvas} aria-hidden="true">
              <LoadedScene beat={activeBeat} snapshot={snapshot} onHandoff={onHandoff} onReady={onReady} />
            </div>
          </SceneBoundary>
        ) : presentation ? (
          <div className={styles.flat}>
            <Workshop2D beat={activeBeat} snapshot={snapshot} still={presentation === "still"} handoff={handoff} />
          </div>
        ) : (
          <ScenePlaceholder />
        )}

        {demo ? (
          <p className={styles.demo} data-testid="demo-data">
            DEMO DATA
          </p>
        ) : null}

        {lobby ? (
          snapshot.players.length >= 3 ? (
            <p className={styles.start} data-testid="start-game" role="status">
              Start the game
            </p>
          ) : (
            <p className={styles.waiting} role="status">
              Waiting for players to text JOIN.
            </p>
          )
        ) : null}

        {children}
      </section>

      <SideCard
        code={view.game.code}
        playerCount={joined.length}
        phase={snapshot.phase}
        leaksBlocked={view.leaksBlocked}
        played={played}
        totalBeats={beats.length}
        replies={view.feed.map((item) => ({ id: item.id, at: item.at }))}
        canReplayReveal={snapshot.revealed}
        onReplayReveal={replayReveal}
      />

      <p className={styles.srOnly} aria-live="polite" data-testid="workshop-caption">
        {caption}
      </p>
    </div>
  );
}
