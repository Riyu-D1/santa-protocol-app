"use client";

import type { SceneBeat, ScenePhase } from "../../_lib/beats";
import { padCount } from "../../_lib/format";
import type { BadgeReply } from "../../_lib/nebius-badge";
import { workshopAgent } from "../../_lib/workshop";
import { LiveNebiusBadge } from "../LiveNebiusBadge";
import styles from "./SideCard.module.css";

export interface SideCardProps {
  code: string;
  playerCount: number;
  phase: ScenePhase;
  leaksBlocked: number;
  /** Played beats, oldest first. The card shows only the single latest action. */
  played: SceneBeat[];
  replies: BadgeReply[];
}

/**
 * The one small status card next to the scene: code, player count, phase, Guardian count and the
 * latest few events. No roster, no phone digits, no separate log panel.
 */
export function SideCard({ code, playerCount, phase, leaksBlocked, played, replies }: SideCardProps) {
  const latest = played.length > 0 ? played[played.length - 1] : null;

  return (
    <aside className={styles.card} aria-label="Game details" data-testid="status-card">
      <div className={styles.toggle} data-static="true">
        <span className={styles.code}>{code}</span>
        <span className={styles.count} data-testid="player-count">
          <span className={styles.num}>{padCount(playerCount)}</span> {playerCount === 1 ? "player" : "players"}
        </span>
      </div>

      <div className={styles.status}>
        <span className={styles.phase}>{phase}</span>
        {leaksBlocked > 0 ? (
          <span className={styles.leaks}>
            <span className={styles.num}>{padCount(leaksBlocked)}</span> {leaksBlocked === 1 ? "leak" : "leaks"} blocked
          </span>
        ) : null}
      </div>

      {latest ? (
        <p className={styles.now} data-testid="workshop-now">
          <span className={styles.agent}>{workshopAgent(latest.agent).name}</span> {latest.summary}
        </p>
      ) : null}

      {/* Outside the collapsible panel: the model badge stays visible. */}
      <div className={styles.badgeSlot}>
        <LiveNebiusBadge replies={replies} />
      </div>
    </aside>
  );
}
