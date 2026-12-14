import Link from "next/link";
import { readDashboardIndex } from "@/app/api/dashboard/_lib/read-index";
import { Refresh } from "./_components/Refresh";
import styles from "../live/live.module.css";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const index = await readDashboardIndex();
  const databaseOk = index.database === "ok";
  const count = (value: number) => (databaseOk ? value : "—");

  return (
    <main className={styles.wrap}>
      <Refresh />
      <header className={styles.header}>
        <div>
          <p className={styles.wordmark}>Santa Protocol</p>
          <h1 className={styles.pageTitle}>Dashboard</h1>
        </div>
        <Link className={styles.linkButton} href="/live">
          Live view
        </Link>
      </header>
      <div className={styles.board}>
        <section className={styles.card} aria-label="Games">
          <h2>Games</h2>
          <p className={styles.stat}>{count(index.totals.games)}</p>
          {index.database === "unavailable" ? (
            <p className={styles.muted}>Database unavailable. Counts can’t be read.</p>
          ) : null}
        </section>
        <section className={styles.card} aria-label="Players">
          <h2>Players</h2>
          <p className={styles.stat}>{count(index.totals.players)}</p>
        </section>
        <section className={styles.card} aria-label="Referrals">
          <h2>Referrals</h2>
          <p className={styles.stat}>{count(index.totals.referredGames)}</p>
          <p>Games started from a share link</p>
          <p className={styles.stat}>{count(index.totals.distinctSources)}</p>
          <p>Distinct source games</p>
        </section>
      </div>
      <section className={`${styles.card} ${styles.sectionGap}`}>
        <h2>Games in the database</h2>
        {index.database === "unavailable" ? <p>Games can’t be read.</p> : null}
        {index.database === "ok" && index.games.length === 0 ? <p>0 games</p> : null}
        {index.games.length > 0 ? (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>State</th>
                <th>Players</th>
              </tr>
            </thead>
            <tbody>
              {index.games.map((game) => (
                <tr key={game.code}>
                  <td>
                    <Link href={`/live/${encodeURIComponent(game.code)}`}>{game.code}</Link>
                  </td>
                  <td>{game.name}</td>
                  <td className={styles.mono}>
                    {game.state}
                    {game.isDemo ? " · demo" : ""}
                  </td>
                  <td className={styles.matrix}>{game.playerCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>
    </main>
  );
}
