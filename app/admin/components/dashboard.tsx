import { LegalLinks } from "@/components/legal-links";
import styles from "../admin.module.css";
import type { AdminFlash } from "../flash";
import type { AdminSnapshot } from "../stats";
import { DemoControls } from "./demo-controls";
import { OutsideUsers } from "./outside-users";
import { Referrals } from "./referrals";
import { AgentRoster } from "./roster";
import { OperatorPanel } from "./operator";
import type { OperatorSnapshot } from "../stats";

export function AdminDashboard({
  demoMode,
  snapshot,
  operator,
  flash
}: {
  demoMode: boolean;
  snapshot: AdminSnapshot | null;
  operator: OperatorSnapshot | null;
  flash: AdminFlash | null;
}) {
  return (
    <main className={styles.frame}>
      <header className={styles.header}>
        <div>
          <p className={styles.wordmark}>Santa Protocol</p>
          <h1 className={styles.title}>Admin</h1>
        </div>
        <div className={styles.headerActions}>
          <p className={demoMode ? `${styles.mode} ${styles.modeOn}` : styles.mode}>{demoMode ? "Demo mode" : "Demo off"}</p>
          <form action="/admin/session" method="post">
            <input type="hidden" name="intent" value="lock" />
            <button className={`${styles.control} ${styles.ghost}`} type="submit">
              Lock
            </button>
          </form>
        </div>
      </header>
      <p className={styles.lede}>
        Start a labelled demo round and keep tester accounts off the outside-user count. Counts are read from the
        database.
      </p>
      <div className={styles.columns}>
        <AgentRoster />
        <DemoControls demoMode={demoMode} games={snapshot ? snapshot.demoGames : null} flash={flash} />
        <div className={styles.side}>
          <OperatorPanel snapshot={operator} />
          <OutsideUsers
            count={snapshot ? snapshot.outsideCount : null}
            countedOn={snapshot ? snapshot.countedOn : null}
            players={snapshot ? snapshot.players : null}
          />
          <Referrals
            referredGames={snapshot ? snapshot.referrals.referredGames : null}
            distinctSources={snapshot ? snapshot.referrals.distinctSources : null}
            games={snapshot ? snapshot.referrals.games : null}
          />
        </div>
      </div>
      <LegalLinks className="mt-8" />
    </main>
  );
}
