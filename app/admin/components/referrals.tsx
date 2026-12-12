import styles from "../admin.module.css";

export function Referrals({
  referredGames,
  distinctSources,
  games
}: {
  referredGames: number | null;
  distinctSources: number | null;
  games: Array<{ id: string; code: string; name: string }> | null;
}) {
  return (
    <section className={styles.card} aria-labelledby="referrals">
      <h2 id="referrals" className={styles.kicker}>
        Referrals
      </h2>
      <div className={styles.statLine}>
        <p className={styles.count}>{referredGames === null ? "—" : referredGames}</p>
        <p className={styles.meta}>Referred games</p>
      </div>
      <div className={styles.statLine}>
        <p className={styles.count}>{distinctSources === null ? "—" : distinctSources}</p>
        <p className={styles.meta}>Source games</p>
      </div>
      <p className={styles.copy}>Games that record a source game. Names only, never players or pairs.</p>
      {games && games.length === 0 ? <p className={styles.copy}>0 referred games.</p> : null}
      {games === null ? <p className={styles.copy}>Counts stay hidden until the database can be read.</p> : null}
      <ul>
        {games?.map((game) => (
          <li key={game.id} className={styles.referral}>
            <span>{game.name}</span>
            <span>{game.code}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
