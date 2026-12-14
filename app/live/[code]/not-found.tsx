import Link from "next/link";
import styles from "../live.module.css";

export default function LiveNotFound() {
  return (
    <main className={styles.wrap}>
      <p className={styles.wordmark}>Santa Protocol</p>
      <h1>No game with that code</h1>
      <p>No board exists with that code. Check the code, or open the labelled MOCK preview.</p>
      <Link className={styles.linkButton} href="/live/MOCK">
        MOCK preview
      </Link>
    </main>
  );
}
