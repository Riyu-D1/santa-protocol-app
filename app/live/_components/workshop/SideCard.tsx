"use client";

import { useId, useState, useSyncExternalStore } from "react";
import type { SceneBeat, ScenePhase } from "../../_lib/beats";
import { formatTime, padCount } from "../../_lib/format";
import type { BadgeReply } from "../../_lib/nebius-badge";
import type { PublicPlayer } from "../../_lib/public-view";
import { workshopAgent } from "../../_lib/workshop";
import { LiveNebiusBadge } from "../LiveNebiusBadge";
import styles from "./SideCard.module.css";

const NARROW = "(max-width: 767px)";
const MAX_PLAYERS = 6;

function subscribeNarrow(onChange: () => void): () => void {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW).matches,
    () => false
  );
}

export interface SideCardProps {
  code: string;
  playerCount: number;
  players: PublicPlayer[];
  phase: ScenePhase;
  leaksBlocked: number;
  /** Played beats, oldest first. The card shows the newest four. */
  played: SceneBeat[];
  replies: BadgeReply[];
}

/** The one quiet panel next to the scene: code, players, phase, Guardian count and recent events. */
export function SideCard({ code, playerCount, players, phase, leaksBlocked, played, replies }: SideCardProps) {
  const narrow = useNarrow();
  const [choice, setChoice] = useState<boolean | null>(null);
  const open = choice ?? !narrow;
  const panelId = useId();
  const recent = played.slice(-4).reverse();
  const joined = players.filter((player) => player.state !== "LEFT");
  const shown = joined.slice(0, MAX_PLAYERS);

  return (
    <aside className={styles.card} aria-label="Game details" data-open={choice === null ? "auto" : String(open)}>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setChoice(!open)}
      >
        <span className={styles.code}>{code}</span>
        <span className={styles.count} data-testid="player-count">
          <span className={styles.num}>{padCount(playerCount)}</span> {playerCount === 1 ? "player" : "players"}
        </span>
        <span className={styles.chevron} aria-hidden="true" />
        <span className={styles.srOnly}>{open ? "Hide game details" : "Show game details"}</span>
      </button>

      <div id={panelId} className={styles.panel} hidden={!open}>
        <dl className={styles.facts}>
          <div>
            <dt>Phase</dt>
            <dd>{phase}</dd>
          </div>
          <div>
            <dt>Leaks blocked</dt>
            <dd className={styles.num}>{padCount(leaksBlocked)}</dd>
          </div>
        </dl>

        {shown.length > 0 ? (
          <ul className={styles.players} aria-label="Players">
            {shown.map((player) => (
              <li key={player.id}>
                <span className={styles.playerName}>{player.label}</span>
                <span className={styles.handle}>{player.handleMasked}</span>
              </li>
            ))}
            {joined.length > shown.length ? (
              <li className={styles.more}>{joined.length - shown.length} more</li>
            ) : null}
          </ul>
        ) : null}

        <div className={styles.feed} data-testid="workshop-feed">
          <p className={styles.feedTitle}>Latest</p>
          {recent.length === 0 ? (
            <p className={styles.empty}>No workshop events yet.</p>
          ) : (
            <ol className={styles.events}>
              {recent.map((beat) => (
                <li key={beat.id} data-testid="workshop-beat" data-kind={beat.kind}>
                  <p className={styles.eventHead}>
                    <span className={styles.agent}>{workshopAgent(beat.agent).name}</span>
                    {beat.at ? (
                      <time className={styles.time} dateTime={beat.at}>
                        {formatTime(beat.at, "UTC")} UTC
                      </time>
                    ) : null}
                  </p>
                  <p className={styles.summary}>{beat.summary}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      {/* Outside the collapsible panel: the model badge stays visible. */}
      <div className={styles.badgeSlot}>
        <LiveNebiusBadge replies={replies} />
      </div>
    </aside>
  );
}
