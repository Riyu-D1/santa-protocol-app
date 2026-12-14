import Link from "next/link";
import { readDashboardIndex } from "@/app/api/dashboard/_lib/read-index";
import { readReferrals } from "@/app/api/dashboard/_lib/read-live";
import { CodeForm } from "./_components/CodeForm";
import { LiveNebiusBadge } from "./_components/LiveNebiusBadge";
import styles from "./live.module.css";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Live board",
  description: "A public read-only Santa Protocol workshop board. Phone numbers are masked and pairs are never shown.",
  alternates: { canonical: "/live" }
};

export default async function LiveIndexPage() {
  const [index, referrals] = await Promise.all([readDashboardIndex(), readReferrals()]);
  const open = index.games.filter((game) => game.state === "OPEN" || game.state === "POLLING" || game.state === "COLLECTING");

  return (
    <main className={styles.wrap}>
      <header className={styles.header}>
        <div>
          <p className={styles.wordmark}>Santa Protocol</p>
          <h1 className={styles.pageTitle}>Live board</h1>
        </div>
      </header>
      <p>Public read-only view. Phone numbers stay masked. Matches are sent privately; no pairs are ever shown.</p>
      <LiveNebiusBadge replies={[]} />
      <div className={styles.stack}>
        <section className={styles.card}>
          <h2>Open a game</h2>
          <CodeForm />
          {index.database === "unavailable" ? (
            <p className={styles.muted}>Database unavailable — open games can’t be read.</p>
          ) : open.length > 0 ? (
            <div className={styles.links}>
              {open.map((game) => (
                <Link key={game.code} href={`/live/${encodeURIComponent(game.code)}`}>
                  {game.name} · {game.code}
                </Link>
              ))}
            </div>
          ) : (
            <p className={styles.muted}>No open games found.</p>
          )}
        </section>
        <section className={styles.card} aria-label="Referrals">
          <h2>Referrals</h2>
          {referrals.referredGames === 0 && referrals.distinctSources === 0 ? (
            <p className={styles.muted}>No referral data yet.</p>
          ) : (
            <>
              <p className={styles.stat}>{referrals.referredGames}</p>
              <p>Games started from a share link</p>
              <p className={styles.stat}>{referrals.distinctSources}</p>
              <p>Distinct source games</p>
            </>
          )}
          {referrals.source === "unavailable" ? <p className={styles.muted}>Database unavailable — referral counts can’t be read.</p> : null}
        </section>
        <section className={styles.card}>
          <h2>Labelled preview</h2>
          <p className={styles.muted}>MOCK data, not a count of real games.</p>
          <div className={styles.links}>
            <Link href="/live/MOCK?moment=block">Guardian block</Link>
            <Link href="/live/MOCK?moment=paid">Paid flip</Link>
            <Link href="/live/MOCK?moment=reveal">Gift exchange complete</Link>
          </div>
        </section>
      </div>
    </main>
  );
}
