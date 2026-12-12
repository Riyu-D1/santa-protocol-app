"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatTime, padCount } from "../../_lib/format";
import type { PublicLiveView } from "../../_lib/public-view";
import {
  beatDuration,
  handoffBetween,
  playerInitials,
  workshopAgent,
  workshopPresentation,
  type WorkshopEvent,
  type WorkshopPresentation
} from "../../_lib/workshop";
import styles from "./workshop.module.css";

const WorkshopScene = dynamic(() => import("./WorkshopScene"), {
  ssr: false,
  loading: () => <p className={styles.rest}>Opening the workshop</p>
});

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

function Timeline({
  active,
  showMotion
}: {
  active: WorkshopEvent | null;
  showMotion: boolean;
}) {
  return (
    <div>
      <div className={styles.roster}>
        {["santa", "interviewer", "giftscout", "matchmaker", "treasurer"].map((id) => {
          const agent = workshopAgent(id as WorkshopEvent["agent"]);
          const on = active?.agent === agent.id;
          return (
            <div
              key={agent.id}
              className={styles.agent}
              style={on ? { borderColor: agent.color } : undefined}
              data-active={on ? "true" : "false"}
            >
              <Image src={agent.avatar} alt="" width={36} height={36} className={styles.avatar} />
              <span>
                <strong>{agent.name}</strong>
                <span className={styles.duty}>{agent.duty}</span>
              </span>
            </div>
          );
        })}
      </div>
      {active?.kind === "search" ? <div className={styles.scan} aria-hidden="true" /> : null}
      {active?.kind === "draw" ? (
        <div className={showMotion ? `${styles.cards} ${styles.cardsShuffle}` : styles.cards} aria-hidden="true">
          {Array.from({ length: 5 }, (_, index) => (
            <span key={index} className={styles.blank} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ElfWorkshop({ view, lobbyPreview = false }: { view: PublicLiveView; lobbyPreview?: boolean }) {
  const lobby = lobbyPreview || view.game.state === "DRAFT" || view.game.state === "OPEN";
  const players = view.players.filter((player) => player.state !== "LEFT");
  const events = useMemo(
    () => (lobby ? view.workshop.filter((event) => event.kind === "join") : view.workshop),
    [lobby, view.workshop]
  );
  const eventKey = events.map((event) => event.id).join("|");
  const played = useRef(new Set<string>());
  const [presentation, setPresentation] = useState<WorkshopPresentation>("timeline");
  const [cursor, setCursor] = useState<string | null>(null);
  const [playedCount, setPlayedCount] = useState(0);
  const demo = view.mock || view.game.isDemo;
  const canStart = lobby && players.length >= 3;

  useEffect(() => {
    const apply = () => setPresentation(workshopPresentation());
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

  useEffect(() => {
    if (presentation === "still" || events.every((event) => played.current.has(event.id))) {
      for (const event of events) played.current.add(event.id);
      const last = events.at(-1)?.id ?? null;
      const timer = window.setTimeout(() => {
        setCursor(last);
        setPlayedCount(events.length);
      }, 0);
      return () => window.clearTimeout(timer);
    }
    const unseen = events.filter((event) => !played.current.has(event.id));
    let index = 0;
    let timer = 0;
    const step = () => {
      const event = unseen[index];
      if (!event) return;
      played.current.add(event.id);
      setCursor(event.id);
      setPlayedCount(played.current.size);
      index += 1;
      if (index < unseen.length) {
        timer = window.setTimeout(step, beatDuration(event.kind));
      }
    };
    timer = window.setTimeout(step, 220);
    return () => window.clearTimeout(timer);
  }, [presentation, eventKey, events]);

  const cursorIndex = events.findIndex((event) => event.id === cursor);
  const active = cursorIndex >= 0 ? (events[cursorIndex] ?? null) : null;
  const previous = cursorIndex > 0 ? (events[cursorIndex - 1] ?? null) : null;
  const handoff = handoffBetween(previous, active);
  const speaking = active ? workshopAgent(active.agent) : null;

  return (
    <section className={styles.workshop} aria-label="Elf workshop" data-testid="elf-workshop">
      {demo ? (
        <p className={styles.demo} data-testid="demo-data">
          DEMO DATA
        </p>
      ) : null}
      <div className={styles.layout}>
        <div className={styles.stage}>
          <div className={styles.heading}>
            <h2>Elf workshop</h2>
            <p className={styles.count} data-testid="player-count">
              {padCount(players.length)}
              <span>{players.length === 1 ? "player" : "players"}</span>
            </p>
          </div>
          <ul className={styles.bubbles}>
            {players.map((player) => (
              <li key={player.id} className={styles.bubble} data-testid="player-bubble">
                <span className={styles.mark}>{playerInitials(player.label)}</span>
                <span className={styles.bubbleName}>{player.label}</span>
              </li>
            ))}
          </ul>
          {canStart ? (
            <p className={styles.start} data-testid="start-game" role="status">
              Start the game
            </p>
          ) : null}
          {lobby && players.length < 3 ? <p className={styles.hostLine}>Waiting for players to text JOIN.</p> : null}
          <div
            className={styles.viewport}
            data-testid="workshop-stage"
            data-mode={presentation}
            data-played={playedCount}
            data-total={events.length}
            data-kind={active?.kind ?? ""}
          >
            {presentation === "scene" ? (
              <SceneBoundary onFail={() => setPresentation("timeline")}>
                <div className={styles.canvas} aria-hidden="true">
                  <WorkshopScene active={active} handoff={handoff} playerCount={players.length} />
                </div>
              </SceneBoundary>
            ) : (
              <Timeline active={active} showMotion={presentation === "timeline"} />
            )}
          </div>
          {active && speaking ? (
            <div className={styles.speech} data-testid="workshop-speech" style={{ borderLeftColor: speaking.color }}>
              <Image src={speaking.avatar} alt="" width={36} height={36} className={styles.avatar} />
              <p>
                <span className={styles.who}>{speaking.name}</span>
                {active.summary}
              </p>
            </div>
          ) : null}
        </div>
        <aside className={styles.log} aria-label="Workshop activity" data-testid="workshop-feed">
          <h2>Workshop</h2>
          {events.length === 0 ? <p className={styles.rest}>0 events</p> : null}
          <ol className={styles.feed}>
            {events.map((event) => {
              const agent = workshopAgent(event.agent);
              return (
                <li key={event.id} className={styles.row} data-testid="workshop-beat" data-kind={event.kind}>
                  <Image src={agent.avatar} alt="" width={36} height={36} className={styles.avatar} />
                  <div>
                    <time className={styles.when} dateTime={event.at}>
                      {formatTime(event.at, "UTC")} UTC
                    </time>
                    <span className={styles.who}>{agent.name}</span>
                    <p className={styles.summary}>{event.summary}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </aside>
      </div>
    </section>
  );
}
