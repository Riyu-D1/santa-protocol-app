import { LegalLinks } from "@/components/legal-links";
import styles from "../admin.module.css";
import type { AdminFlash } from "../flash";

export function AdminGate({ flash, configured }: { flash: AdminFlash | null; configured: boolean }) {
  return (
    <main className={styles.frame}>
      <header className={styles.header}>
        <div>
          <p className={styles.wordmark}>Santa Protocol</p>
          <h1 className={styles.title}>Admin</h1>
        </div>
      </header>
      <section className={`${styles.card} ${styles.narrow}`}>
        <h2 className={styles.kicker}>Token</h2>
        {flash ? (
          <p className={flash.tone === "error" ? styles.flashError : styles.flash} role="status">
            <span className={styles.flashTitle}>{flash.title}</span>
            <span>{flash.body}</span>
          </p>
        ) : null}
        {configured ? (
          <form className={styles.stack} action="/admin/session" method="post">
            <input type="hidden" name="intent" value="unlock" />
            <label className={styles.srOnly} htmlFor="admin-user">
              Username
              <input id="admin-user" name="username" type="text" autoComplete="username" defaultValue="admin" readOnly />
            </label>
            <label className={styles.label} htmlFor="admin-token">
              Admin token
              <input
                id="admin-token"
                className={styles.input}
                name="token"
                type="password"
                autoComplete="current-password"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                required
                maxLength={256}
              />
            </label>
            <button className={`${styles.control} ${styles.primary}`} type="submit">
              Unlock
            </button>
          </form>
        ) : (
          <p className={styles.copy}>ADMIN_TOKEN is not set, so this page stays locked.</p>
        )}
      </section>
      <LegalLinks className="mt-8" />
    </main>
  );
}
