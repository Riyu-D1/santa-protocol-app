import Link from "next/link";
import { LegalLinks } from "@/components/legal-links";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { readDashboardIndex } from "@/app/api/dashboard/_lib/read-index";
import { ADMIN_COOKIE, sessionMatches } from "@/app/admin/auth";
import { loadEnv } from "@/lib/config/env";
import { Refresh } from "./_components/Refresh";
import styles from "../live/live.module.css";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  // Operator-only: this aggregates every game in the database, so it follows
  // the same gate as /admin rather than sitting public.
  let token: string | undefined;
  try {
    token = loadEnv().ADMIN_TOKEN;
  } catch {
    token = undefined;
  }
  const jar = await cookies();
  if (!sessionMatches(jar.get(ADMIN_COOKIE)?.value, token)) {
    redirect("/admin");
  }
  const index = await readDashboardIndex();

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
          <p className={styles.stat}>{index.totals.games}</p>
          {index.database === "unavailable" ? (
            <p className={styles.muted}>Database unavailable. Count is 0.</p>
          ) : null}
        </section>
        <section className={styles.card} aria-label="Players">
          <h2>Players</h2>
          <p className={styles.stat}>{index.totals.players}</p>
        </section>
        <section className={styles.card} aria-label="Referrals">
          <h2>Referrals</h2>
          <p className={styles.stat}>{index.totals.referredGames}</p>
          <p>Games started from a share link</p>
          <p className={styles.stat}>{index.totals.distinctSources}</p>
          <p>Distinct source games</p>
        </section>
      </div>
      <section className={`${styles.card} ${styles.sectionGap}`}>
        <h2>Games in the database</h2>
        {index.games.length === 0 ? <p>0 games</p> : null}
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
      <LegalLinks className="mt-8" />
    </main>
  );
}
