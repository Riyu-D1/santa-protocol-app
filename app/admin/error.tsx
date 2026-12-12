"use client";

import styles from "./admin.module.css";

export default function AdminError() {
  return (
    <main className={styles.frame}>
      <h1 className={styles.title}>Admin is unavailable</h1>
      <p className={styles.lede}>Reload the page. Counts stay hidden when the database cannot be read.</p>
    </main>
  );
}
