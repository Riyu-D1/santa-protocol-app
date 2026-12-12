"use client";

import type { CSSProperties } from "react";
import type { SceneBeat, SceneSnapshot } from "../../_lib/beats";
import { WORKSHOP_AGENTS, workshopAgent, type WorkshopAgentId } from "../../_lib/workshop";
import styles from "./Workshop2D.module.css";

const INK = "#111111";
const RED = "#c8102e";
const SNOW = "#ffffff";
const LINE = "#e4e1dd";

const STATION_NAMES: Record<WorkshopAgentId, string> = {
  santa: "Desk",
  interviewer: "Booth",
  giftscout: "Shelf",
  matchmaker: "Hat",
  treasurer: "Till"
};

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function Accessory({ agent }: { agent: WorkshopAgentId }) {
  switch (agent) {
    case "interviewer":
      return (
        <g>
          <rect x="34" y="37" width="10" height="13" rx="1.5" fill={SNOW} stroke={INK} strokeWidth="1.5" />
          <path d="M36.5 42h5M36.5 45h5" stroke={INK} strokeWidth="1.2" strokeLinecap="round" />
        </g>
      );
    case "giftscout":
      return (
        <g>
          <circle cx="39" cy="40" r="4.5" fill={SNOW} stroke={INK} strokeWidth="1.5" />
          <path d="M42.2 43.2l3.8 3.8" stroke={INK} strokeWidth="2" strokeLinecap="round" />
        </g>
      );
    case "matchmaker":
      return (
        <g>
          <rect x="34" y="38" width="8" height="11" rx="1.5" fill={SNOW} stroke={INK} strokeWidth="1.5" transform="rotate(-12 38 43)" />
          <rect x="37" y="37" width="8" height="11" rx="1.5" fill={SNOW} stroke={INK} strokeWidth="1.5" transform="rotate(10 41 42)" />
        </g>
      );
    case "treasurer":
      return (
        <g>
          <circle cx="40" cy="44" r="5" fill={INK} />
          <circle cx="40" cy="44" r="2.6" fill="none" stroke={SNOW} strokeWidth="1.2" />
        </g>
      );
    default:
      return null;
  }
}

/** A small elf bot: white body, red hat, ink visor. Santa wears the red suit. */
export function ElfBot2D({ agent }: { agent: WorkshopAgentId }) {
  const santa = agent === "santa";
  return (
    <svg className={styles.elf} viewBox="0 0 48 60" aria-hidden="true" focusable="false">
      <ellipse cx="24" cy="57" rx="13" ry="2.5" fill={INK} opacity="0.08" />
      <ellipse cx="24" cy="44" rx="12" ry="12" fill={santa ? RED : SNOW} stroke={INK} strokeWidth="1.5" />
      {santa ? <rect x="12.5" y="44" width="23" height="4" fill={INK} /> : null}
      {santa ? <rect x="21.5" y="43.5" width="5" height="5" rx="1" fill={SNOW} stroke={INK} strokeWidth="1" /> : null}
      <circle cx="24" cy="25" r="10" fill={SNOW} stroke={INK} strokeWidth="1.5" />
      {santa ? <path d="M14.5 27c1 7 5 10 9.5 10s8.5-3 9.5-10c-3 2-6 2.5-9.5 2.5s-6.5-.5-9.5-2.5z" fill={SNOW} stroke={INK} strokeWidth="1.2" /> : null}
      <rect x="16" y="21" width="16" height="7" rx="3.5" fill={INK} />
      <circle cx="21" cy="24.5" r="1.2" fill={SNOW} />
      <circle cx="27" cy="24.5" r="1.2" fill={SNOW} />
      <path d="M14.5 17.5C17 9 21 4.5 30 4.5c-2 3-1 7 3.5 13z" fill={RED} stroke={INK} strokeWidth="1.2" strokeLinejoin="round" />
      <rect x="13" y="15.5" width="22" height="4.5" rx="2.25" fill={SNOW} stroke={INK} strokeWidth="1.2" />
      <circle cx="30.5" cy="4.5" r="3" fill={SNOW} stroke={INK} strokeWidth="1.2" />
      <Accessory agent={agent} />
    </svg>
  );
}

function Station({ agent }: { agent: WorkshopAgentId }) {
  const common = { fill: SNOW, stroke: INK, strokeWidth: 1.5, strokeLinejoin: "round" as const };
  return (
    <svg className={styles.station} viewBox="0 0 80 48" aria-hidden="true" focusable="false">
      {agent === "santa" ? (
        <g>
          <rect x="6" y="22" width="68" height="6" rx="2" {...common} />
          <path d="M12 28v18M68 28v18" stroke={INK} strokeWidth="1.5" strokeLinecap="round" />
          <rect x="30" y="8" width="11" height="14" rx="2.5" {...common} />
          <rect x="49" y="14" width="14" height="8" rx="1.5" fill={LINE} stroke={INK} strokeWidth="1.2" />
        </g>
      ) : null}
      {agent === "interviewer" ? (
        <g>
          <rect x="16" y="3" width="48" height="43" rx="5" {...common} />
          <rect x="24" y="10" width="32" height="18" rx="3" fill={LINE} stroke={INK} strokeWidth="1.2" />
          <path d="M16 34h48" stroke={INK} strokeWidth="1.2" />
        </g>
      ) : null}
      {agent === "giftscout" ? (
        <g>
          <path d="M10 4v42M70 4v42" stroke={INK} strokeWidth="1.5" strokeLinecap="round" />
          <path d="M10 22h60M10 44h60" stroke={INK} strokeWidth="1.5" strokeLinecap="round" />
          <rect x="16" y="10" width="12" height="12" rx="1.5" {...common} />
          <rect x="33" y="13" width="9" height="9" rx="1.5" fill={LINE} stroke={INK} strokeWidth="1.2" />
          <rect x="48" y="30" width="14" height="14" rx="1.5" {...common} />
          <path d="M55 30v14M48 37h14" stroke={RED} strokeWidth="1.5" />
        </g>
      ) : null}
      {agent === "matchmaker" ? (
        <g>
          <rect x="30" y="8" width="10" height="14" rx="1.5" {...common} transform="rotate(-14 35 15)" />
          <rect x="40" y="7" width="10" height="14" rx="1.5" {...common} transform="rotate(12 45 14)" />
          <path d="M24 22h32l-3 22H27z" fill={INK} />
          <rect x="18" y="20" width="44" height="5" rx="2.5" fill={INK} />
        </g>
      ) : null}
      {agent === "treasurer" ? (
        <g>
          <path d="M14 46l4-24h44l4 24z" {...common} />
          <rect x="24" y="6" width="32" height="14" rx="2" {...common} />
          <rect x="28" y="9" width="24" height="8" rx="1" fill={INK} />
          <path d="M24 30h6M37 30h6M50 30h6M24 37h6M37 37h6M50 37h6" stroke={INK} strokeWidth="2" strokeLinecap="round" />
        </g>
      ) : null}
    </svg>
  );
}

function GiftBox() {
  return (
    <svg className={styles.gift} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect x="3" y="7" width="14" height="11" rx="1.5" fill={SNOW} stroke={INK} strokeWidth="1.3" />
      <rect x="2" y="5" width="16" height="4" rx="1" fill={SNOW} stroke={INK} strokeWidth="1.3" />
      <path d="M10 5v13" stroke={RED} strokeWidth="2" />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg className={styles.phone} viewBox="0 0 16 24" aria-hidden="true" focusable="false">
      <rect x="1.5" y="1" width="13" height="22" rx="3" fill={SNOW} stroke={INK} strokeWidth="1.4" />
      <rect x="4" y="6" width="6" height="3" rx="1.5" fill={LINE} />
      <rect x="6" y="11" width="6" height="3" rx="1.5" fill={INK} />
    </svg>
  );
}

const FLAKES = Array.from({ length: 14 }, (_, index) => ({
  left: `${(index * 37 + 11) % 100}%`,
  delay: `${-((index * 1.7) % 9).toFixed(1)}s`,
  duration: `${9 + (index % 5) * 1.6}s`,
  size: 3 + (index % 3)
}));

export function Workshop2D({
  beat,
  snapshot,
  still,
  handoff
}: {
  beat: SceneBeat | null;
  snapshot: SceneSnapshot;
  /** Reduced motion: no snowfall, no lift transitions. */
  still: boolean;
  handoff: boolean;
}) {
  const actingIndex = beat ? WORKSHOP_AGENTS.findIndex((agent) => agent.id === beat.agent) : -1;
  const speaker = beat ? workshopAgent(beat.agent) : null;
  const inChat = snapshot.players.filter((player) => player.inChat).length;
  const bubbleX = actingIndex >= 0 ? `${((actingIndex + 0.5) / WORKSHOP_AGENTS.length) * 100}%` : "50%";

  return (
    <div className={styles.root} data-still={still ? "true" : "false"} data-testid="workshop-2d">
      {still ? null : (
        <div className={styles.snow} aria-hidden="true">
          {FLAKES.map((flake, index) => (
            <span
              key={index}
              style={
                {
                  left: flake.left,
                  width: flake.size,
                  height: flake.size,
                  animationDelay: flake.delay,
                  animationDuration: flake.duration
                } as CSSProperties
              }
            />
          ))}
        </div>
      )}

      <div className={styles.lobby}>
        {snapshot.players.length === 0 ? (
          <p className={styles.quiet}>No players yet.</p>
        ) : (
          <ul className={styles.players} aria-label="Players">
            {snapshot.players.map((player) => (
              <li
                key={player.id}
                className={styles.player}
                data-testid="player-bubble"
                data-in-chat={player.inChat ? "true" : "false"}
              >
                <span className={styles.globe} aria-hidden="true">
                  {player.initials}
                </span>
                <span className={styles.playerName}>{player.label}</span>
              </li>
            ))}
          </ul>
        )}
        {snapshot.groupCreated ? (
          <p className={styles.chat}>
            <PhoneIcon />
            <span>
              <span className={styles.num}>{inChat}</span> in the group chat
            </span>
          </p>
        ) : null}
      </div>

      <div className={styles.floorArea}>
        <div className={styles.bubbleLane}>
          {beat && speaker ? (
            <div key={beat.id} className={styles.speechWrap} style={{ "--x": bubbleX } as CSSProperties}>
              <div className={styles.speech} data-testid="workshop-speech">
                <p>
                  <span className={styles.who}>{speaker.name}</span>
                  {beat.summary}
                </p>
              </div>
              <span className={styles.tail} aria-hidden="true" />
            </div>
          ) : null}
        </div>
        <ol className={styles.stations} aria-label="Workshop stations">
          {WORKSHOP_AGENTS.map((agent, index) => {
            const acting = index === actingIndex;
            return (
              <li key={agent.id} className={styles.stationCell} data-active={acting ? "true" : "false"}>
                <div className={styles.bot}>
                  {acting && handoff ? <GiftBox /> : null}
                  <ElfBot2D agent={agent.id} />
                  <span className={styles.ring} aria-hidden="true" />
                </div>
                <Station agent={agent.id} />
                <span className={styles.stationName}>
                  {agent.name}
                  <span className={styles.srOnly}> at the {STATION_NAMES[agent.id].toLowerCase()}</span>
                </span>
              </li>
            );
          })}
        </ol>
        <div className={styles.floor} aria-hidden="true" />
      </div>

      <div className={styles.props}>
        {snapshot.wishCount + snapshot.searchCount + snapshot.drawCount > 0 ? (
          <ul className={styles.counts} aria-label="Counts">
            {snapshot.wishCount > 0 ? <li>{plural(snapshot.wishCount, "wishlist", "wishlists")}</li> : null}
            {snapshot.searchCount > 0 ? <li>{plural(snapshot.searchCount, "gift idea", "gift ideas")}</li> : null}
            {snapshot.drawCount > 0 ? <li>{plural(snapshot.drawCount, "pair drawn", "pairs drawn")}</li> : null}
          </ul>
        ) : null}

        {snapshot.poll ? (
          <div className={styles.poll} aria-label={`${snapshot.poll.purpose} poll`} role="group">
            <p className={styles.propTitle}>{snapshot.poll.purpose === "budget" ? "Budget poll" : "Poll"}</p>
            <ul>
              {snapshot.poll.options.map((option) => (
                <li key={option.id}>
                  <span>{option.text}</span>
                  <span className={styles.num}>{option.votes}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {snapshot.payments.length > 0 ? (
          <ul className={styles.tickets} aria-label="Payments">
            {snapshot.payments.map((payment) => (
              <li key={payment.id} className={styles.ticket} data-stamped={payment.stamped ? "true" : "false"}>
                <span className={styles.ticketName}>{payment.label}</span>
                <span className={styles.ticketStatus}>{payment.stamped ? "Paid" : "Requested"}</span>
                {payment.mock ? <span className={styles.mockTag}>Mock</span> : null}
              </li>
            ))}
          </ul>
        ) : null}

        {snapshot.revealed && snapshot.pairs ? (
          <div className={styles.reveal}>
            <p className={styles.revealWord}>Gifts revealed</p>
            <p>Ho ho. Here&apos;s who is giving a gift to whom.</p>
            <ul className={styles.tags}>
              {snapshot.pairs.map((pair) => (
                <li key={`${pair.giverLabel}-${pair.receiverLabel}`} className={styles.tag}>
                  <span>
                    <span className={styles.tagLabel}>From</span> {pair.giverLabel}
                  </span>
                  <span>
                    <span className={styles.tagLabel}>To</span> {pair.receiverLabel}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
