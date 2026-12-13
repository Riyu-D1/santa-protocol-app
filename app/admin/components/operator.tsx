import styles from "../admin.module.css";
import type { OperatorSnapshot } from "../stats";

function Cell({ label, value }: { label: string; value: number | string | null }) {
  return (
    <div className={styles.statLine}>
      <p className={styles.count}>{value === null ? "—" : value}</p>
      <p className={styles.meta}>{label}</p>
    </div>
  );
}

/** Provider health and job-queue depth. No key material, no PII — counts only. */
export function OperatorPanel({ snapshot }: { snapshot: OperatorSnapshot | null }) {
  return (
    <section className={styles.card} aria-labelledby="operator">
      <h2 id="operator" className={styles.kicker}>
        Operator
      </h2>
      {snapshot === null ? (
        <p className={styles.copy}>Operator data stays hidden until the database can be read.</p>
      ) : (
        <>
          <div className={styles.statLine}>
            <p className={styles.count}>{snapshot.provider.configured ? "ok" : "off"}</p>
            <p className={styles.meta}>
              Messaging provider: {snapshot.provider.name}
              {snapshot.provider.configured ? "" : " (not configured — nothing can send)"}
            </p>
          </div>
          <Cell label="Outbox queued" value={snapshot.queue.outboxQueued} />
          <Cell label="Outbox failed" value={snapshot.queue.outboxFailed} />
          <Cell label="Inbound jobs pending" value={snapshot.queue.inboundJobsPending} />
          <Cell label="Scheduled tasks pending" value={snapshot.queue.scheduledTasksPending} />
          <div className={styles.buttonRow}>
            <form action="/admin/session" method="post">
              <input type="hidden" name="intent" value="retry-failed" />
              <button className={`${styles.control} ${styles.button}`} type="submit">
                Retry failed jobs
              </button>
            </form>
            <form action="/admin/session" method="post">
              <input type="hidden" name="intent" value="retention" />
              <button className={`${styles.control} ${styles.button}`} type="submit">
                Run retention sweep
              </button>
            </form>
          </div>
          <p className={styles.copy}>A dash means the table has not been migrated yet.</p>
        </>
      )}
    </section>
  );
}
