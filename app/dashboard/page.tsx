import Image from "next/image";
import Link from "next/link";
import { readDashboardIndex } from "@/app/api/dashboard/_lib/read-index";
import { Refresh } from "./_components/Refresh";
import styles from "./dashboard.module.css";

export const dynamic = "force-dynamic";

const HOUSE = [
  { src: "/agents/santa.jpg", name: "Santa", ring: true },
  { src: "/agents/interviewer.jpg", name: "Interviewer", ring: false },
  { src: "/agents/giftscout.jpg", name: "Gift Scout", ring: false },
  { src: "/agents/matchmaker.jpg", name: "Matchmaker", ring: false },
  { src: "/agents/treasurer.jpg", name: "Treasurer", ring: false }
] as const;

const BULB_COUNT = 13;

export default async function DashboardPage() {
  const index = await readDashboardIndex();

  return (
    <main className={styles.wrap}>
      <Refresh />
      <div className={styles.lights} aria-hidden="true">
        {Array.from({ length: BULB_COUNT }, (_, bulb) => (
          <span key={bulb} className={styles.bulb} />
        ))}
      </div>
      <header className={styles.header}>
        <div>
          <p className={styles.wordmark}>Santa Protocol</p>
          <h1 className={styles.pageTitle}>Dashboard</h1>
          <p className={styles.quiet}>
            Real counts from the database. The house is quiet until someone texts in.
          </p>
        </div>
        <Link className={styles.linkButton} href="/live">
          Live view
        </Link>
      </header>
      <section className={styles.house}>
        <h2>In the house</h2>
        <ul className={styles.houseList}>
          {HOUSE.map((elf) => (
            <li key={elf.src}>
              <Image
                src={elf.src}
                alt={elf.name}
                width={64}
                height={64}
                className={elf.ring ? `${styles.portrait} ${styles.portraitSanta}` : styles.portrait}
              />
              <span aria-hidden="true">{elf.name}</span>
            </li>
          ))}
        </ul>
      </section>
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
    </main>
  );
}
