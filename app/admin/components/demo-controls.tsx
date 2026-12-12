import styles from "../admin.module.css";
import type { AdminFlash } from "../flash";
import type { AdminDemoGame } from "../stats";

export function DemoControls({
  demoMode,
  games,
  flash
}: {
  demoMode: boolean;
  games: AdminDemoGame[] | null;
  flash: AdminFlash | null;
}) {
  const titleClass = flash?.title === "BLOCKED" ? `${styles.flashTitle} ${styles.blocked}` : styles.flashTitle;

  return (
    <section className={`${styles.centre} ${styles.card}`} aria-labelledby="demo-controls">
      <h2 id="demo-controls" className={demoMode ? `${styles.kicker} ${styles.kickerSignal}` : styles.kicker}>
        Demo
      </h2>
      {flash ? (
        <p className={flash.tone === "error" ? styles.flashError : styles.flash} role="status">
          <span className={titleClass}>{flash.title}</span>
          <span>{flash.body}</span>
        </p>
      ) : (
        <p className={styles.copy}>No demo action yet.</p>
      )}
      <form className={styles.stack} action="/admin/session" method="post">
        <input type="hidden" name="intent" value="start" />
        <label className={styles.label} htmlFor="demo-name">
          Demo game name
          <input id="demo-name" className={styles.input} name="name" type="text" maxLength={80} defaultValue="Demo round" />
        </label>
        <button className={`${styles.control} ${demoMode ? styles.primary : styles.button}`} type="submit" disabled={!demoMode}>
          Start demo game
        </button>
      </form>
      <div className={styles.stack}>
        {games === null ? <p className={styles.copy}>Demo games stay hidden until the database is configured.</p> : null}
        {games && games.length === 0 ? <p className={styles.copy}>0 demo games.</p> : null}
        {games?.map((game) => (
          <article key={game.id} className={styles.game}>
            <div>
              <p className={styles.state}>{game.state}</p>
              <p className={styles.copy}>
                {game.name} · <span className={styles.handle}>{game.code}</span>
              </p>
            </div>
            <div className={styles.buttonRow}>
              <form action="/admin/session" method="post">
                <input type="hidden" name="intent" value="advance" />
                <input type="hidden" name="gameId" value={game.id} />
                <button className={`${styles.control} ${styles.button}`} type="submit" disabled={!demoMode}>
                  Advance demo state
                </button>
              </form>
              <form action="/admin/session" method="post">
                <input type="hidden" name="intent" value="leak" />
                <input type="hidden" name="gameId" value={game.id} />
                <button className={`${styles.control} ${styles.button}`} type="submit" disabled={!demoMode}>
                  Trigger demo leak
                </button>
              </form>
              <form action="/admin/session" method="post">
                <input type="hidden" name="intent" value="pay" />
                <input type="hidden" name="gameId" value={game.id} />
                <button className={`${styles.control} ${styles.button}`} type="submit" disabled={!demoMode}>
                  Mark demo payments paid <span className={styles.tag}>MOCK</span>
                </button>
              </form>
            </div>
          </article>
        ))}
      </div>
      {demoMode ? null : <p className={styles.meta}>DEMO_MODE is off. These controls stay shut.</p>}
    </section>
  );
}
