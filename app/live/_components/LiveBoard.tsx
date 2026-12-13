"use client";

import { useEffect, useState } from "react";
import { LegalLinks } from "@/components/legal-links";
import { GuardianStrip } from "./GuardianStrip";
import type { LiveMoment, PublicLiveView } from "../_lib/public-view";
import styles from "../live.module.css";
import { ElfWorkshop } from "./workshop/ElfWorkshop";

export function LiveBoard({
  initial,
  moment,
  viewerToken = null,
  lobbyPreview = false
}: {
  initial: PublicLiveView;
  moment: LiveMoment;
  viewerToken?: string | null;
  lobbyPreview?: boolean;
}) {
  const [view, setView] = useState(initial);
  const [dismissedBlock, setDismissedBlock] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams({ game: initial.game.code, moment });
    if (viewerToken) params.set("k", viewerToken);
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
  }, [initial.game.code, moment, viewerToken]);

  const latestBlock = view.blocks[0] ?? null;
  const freshBlock = latestBlock !== null && latestBlock.id !== initial.blocks[0]?.id;
  const showBlock =
    latestBlock !== null && (moment === "block" || freshBlock) && dismissedBlock !== latestBlock.id;
  const live = view.game.state === "OPEN" || view.game.state === "DRAWN";

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <p className={styles.wordmark}>Santa Protocol</p>
        <div className={styles.topMeta}>
          {view.mock ? <span className={`${styles.chip} ${styles.chipMock}`}>Mock</span> : null}
          {!view.mock && view.game.isDemo ? <span className={`${styles.chip} ${styles.chipMock}`}>Demo</span> : null}
          <h1 className={styles.gameName}>{view.game.name}</h1>
          {live ? <span className={styles.liveDot} role="img" aria-label="Live" /> : <span className={styles.muted}>Closed</span>}
        </div>
      </header>

      <ElfWorkshop view={view} lobbyPreview={lobbyPreview}>
        {showBlock && latestBlock ? (
          <div className={styles.toast}>
            <GuardianStrip block={latestBlock} leaksBlocked={view.leaksBlocked} animate />
            <button
              type="button"
              className={styles.toastClose}
              aria-label="Dismiss Guardian block"
              onClick={() => setDismissedBlock(latestBlock.id)}
            >
              ×
            </button>
          </div>
        ) : null}
      </ElfWorkshop>
      <LegalLinks className={styles.legalOverlay} />
    </div>
  );
}
