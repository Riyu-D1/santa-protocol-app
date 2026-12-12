"use client";

import { useEffect, useRef, useState } from "react";
import { GuardianStrip } from "./GuardianStrip";
import { LiveNebiusBadge } from "./LiveNebiusBadge";
import { PaymentCard } from "./PaymentCard";
import { RevealOverlay } from "./RevealOverlay";
import { formatTime, padCount } from "../_lib/format";
import type { LiveMoment, PublicLiveView } from "../_lib/public-view";
import styles from "../live.module.css";
import { ElfWorkshop } from "./workshop/ElfWorkshop";

export function LiveBoard({
  initial,
  moment,
  lobbyPreview = false
}: {
  initial: PublicLiveView;
  moment: LiveMoment;
  lobbyPreview?: boolean;
}) {
  const [view, setView] = useState(initial);
  const [revealOpen, setRevealOpen] = useState(initial.revealed && (moment === "reveal" || !initial.mock));
  const known = useRef(new Set(initial.feed.map((item) => item.id)));
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const openedReveal = useRef(initial.revealed);

  useEffect(() => {
    const params = new URLSearchParams({ game: initial.game.code, moment });
    const source = new EventSource(`/api/dashboard/stream?${params.toString()}`);
    const onState = (event: Event) => {
      const data = JSON.parse((event as MessageEvent<string>).data) as PublicLiveView | { error?: string };
      if (!("game" in data) || !data.game) return;
      setView(data);
    };
    source.addEventListener("state", onState);
    return () => {
      source.removeEventListener("state", onState);
      source.close();
    };
  }, [initial.game.code, moment]);

  useEffect(() => {
    const arrived = view.feed.filter((item) => !known.current.has(item.id));
    if (arrived.length === 0) return;
    for (const item of arrived) known.current.add(item.id);
    setFresh(new Set(arrived.map((item) => item.id)));
  }, [view.feed]);

  useEffect(() => {
    if (view.revealed && !openedReveal.current) {
      openedReveal.current = true;
      setRevealOpen(true);
    }
  }, [view.revealed]);

  const latestBlock = view.blocks[0] ?? null;
  const flipId = moment === "paid" ? view.payments.find((payment) => payment.status === "succeeded")?.id ?? null : null;
  const live = view.game.state !== "CLOSED";

  return (
    <div className={styles.wrap}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.wordmark}>Santa Protocol</h1>
          <p className={styles.kicker}>
            {live ? <span className={styles.liveDot} aria-hidden="true" /> : null}
            <span className={styles.matrix}>{live ? "Live" : "Closed"}</span>
            <span>{view.game.code}</span>
          </p>
        </div>
        <div className={styles.chipRow}>
          {view.mock ? <span className={`${styles.chip} ${styles.chipMock}`}>Mock</span> : null}
          {view.game.isDemo ? <span className={`${styles.chip} ${styles.chipMock}`}>Demo</span> : null}
          <span className={styles.chip}>{view.game.state}</span>
        </div>
      </header>

      <p className={styles.muted}>{view.game.name}</p>
      <LiveNebiusBadge replies={view.feed.map((item) => ({ id: item.id, at: item.at }))} />
      <ElfWorkshop view={view} lobbyPreview={lobbyPreview} />

      <div className={styles.board}>
        <section className={`${styles.card} ${styles.rosterCol}`} aria-label="Agents">
          <h2>Agents</h2>
          <ul className={styles.roster}>
            {view.agents.map((agent) => (
              <li key={agent.name}>
                <span
                  className={`${styles.dot} ${agent.name === "guardian" ? styles.dotRed : agent.active ? styles.dotOn : ""}`}
                  aria-hidden="true"
                />
                <span className={styles.mono}>{agent.name}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className={`${styles.card} ${styles.feedCol}`} aria-label="Agent activity">
          <h2>Activity</h2>
          {latestBlock ? (
            <GuardianStrip
            block={latestBlock}
            leaksBlocked={view.leaksBlocked}
            animate={moment === "block" || latestBlock.id !== initial.blocks[0]?.id}
          />
          ) : (
            <p className={styles.counter}>Leaks blocked: {padCount(view.leaksBlocked)}</p>
          )}
          {view.feed.length === 0 ? <p>0 events</p> : null}
          <ol className={styles.feedList} aria-live="polite">
            {view.feed.map((item) => (
              <li key={item.id} className={fresh.has(item.id) ? `${styles.feedRow} ${styles.arrived}` : styles.feedRow}>
                <time className={`${styles.mono} ${styles.muted}`} dateTime={item.at}>
                  {formatTime(item.at, "UTC")} UTC
                </time>
                <span className={styles.mono}>{item.agent}</span>
                <p>{item.action}</p>
                <span className={`${styles.mono} ${styles.muted}`}>{item.outcome}</span>
              </li>
            ))}
          </ol>
        </section>

        <div className={`${styles.stack} ${styles.stateCol}`}>
          <section className={styles.card} aria-label="Players">
            <h2>Players</h2>
            {view.players.length === 0 ? <p className={styles.stat}>0</p> : null}
            <ul className={styles.roster}>
              {view.players.map((player) => (
                <li key={player.id} className={styles.playerRow}>
                  <span>{player.label}</span>
                  <span className={`${styles.mono} ${styles.muted}`}>{player.handleMasked}</span>
                  <span className={styles.chip}>{player.state}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className={styles.card} aria-label="Poll">
            <h2>Poll</h2>
            {view.polls.length === 0 ? <p className={styles.stat}>0</p> : null}
            {view.polls.map((poll) => (
              <div key={poll.id}>
                <p className={styles.mono}>{poll.purpose}</p>
                {poll.options.map((option) => (
                  <div key={option.optionId} className={styles.pollOption}>
                    <span>{option.text}</span>
                    <span className={styles.votes}>{option.votes}</span>
                  </div>
                ))}
              </div>
            ))}
          </section>

          <section className={styles.card} aria-label="Payments">
            <h2>Payments</h2>
            {view.payments.length === 0 ? <p className={styles.stat}>0</p> : null}
            <div className={styles.stack}>
              {view.payments.map((payment) => (
                <PaymentCard key={payment.id} payment={payment} flip={payment.id === flipId} />
              ))}
            </div>
          </section>

          <section className={styles.card} aria-label="Reveal status">
            <h2>Reveal</h2>
            <p className={styles.counter}>{view.revealed ? "Revealed" : "Hidden"}</p>
            <p>{view.assignmentCount} assignments drawn</p>
            {view.revealed && view.pairs ? (
              view.pairs.map((pair) => (
                <p key={`${pair.giverLabel}-${pair.receiverLabel}`} className={styles.pair}>
                  <span>{pair.giverLabel}</span>
                  <span className={styles.muted}>gives to {pair.receiverLabel}</span>
                </p>
              ))
            ) : (
              <p>Pairs stay hidden until reveal.</p>
            )}
          </section>

          <section className={styles.card} aria-label="Referrals">
            <h2>Referrals</h2>
            <p className={styles.stat}>{view.referrals.referredGames}</p>
            <p>Games started from a share link</p>
            <p className={styles.stat}>{view.referrals.distinctSources}</p>
            <p>Distinct source games</p>
            {view.referrals.source === "unavailable" ? (
              <p className={styles.muted}>Database unavailable. Count is 0.</p>
            ) : null}
          </section>
        </div>
      </div>

      <RevealOverlay open={revealOpen} pairs={view.pairs ?? []} onClose={() => setRevealOpen(false)} />
    </div>
  );
}
