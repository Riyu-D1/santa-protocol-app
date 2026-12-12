import styles from "../admin.module.css";
import type { AdminPlayerRow } from "../stats";

export function OutsideUsers({
  count,
  countedOn,
  players
}: {
  count: number | null;
  countedOn: string | null;
  players: AdminPlayerRow[] | null;
}) {
  return (
    <section className={styles.card} aria-labelledby="outside-users">
      <h2 id="outside-users" className={styles.kicker}>
        Outside users
      </h2>
      <div className={styles.statLine}>
        <p className={styles.count}>{count === null ? "—" : count}</p>
        <p className={styles.meta}>{countedOn ? countedOn : "Date withheld"}</p>
      </div>
      <p className={styles.copy}>
        {count === null
          ? "The count stays hidden until the database can be read."
          : "Players with is_outside_user on. Builders and testers stay off this count."}
      </p>
      {players && players.length === 0 ? <p className={styles.copy}>0 players.</p> : null}
      <ul className={styles.stack}>
        {players?.map((player) => (
          <li key={player.id} className={styles.player}>
            <div className={styles.playerMain}>
              <p className={styles.copy}>{player.displayName}</p>
              <p className={styles.handle}>{player.handleMask}</p>
              <p className={styles.meta}>
                {player.gameName} · {player.gameCode} · {player.joinedOn}
              </p>
            </div>
            <form action="/admin/session" method="post">
              <input type="hidden" name="intent" value="outside" />
              <input type="hidden" name="playerId" value={player.id} />
              <input type="hidden" name="outside" value={player.isOutside ? "false" : "true"} />
              <button
                className={`${styles.control} ${player.isOutside ? styles.pressed : styles.ghost}`}
                type="submit"
                aria-pressed={player.isOutside}
                aria-label={`${player.displayName}, ${player.handleMask}. ${
                  player.isOutside ? "Outside user. Mark as tester." : "Tester. Mark as outside user."
                }`}
              >
                {player.isOutside ? "Outside user" : "Tester"}
              </button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
