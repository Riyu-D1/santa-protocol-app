import Link from "next/link";
import { LegalLinks } from "@/components/legal-links";
import styles from "../live.module.css";

export default function LiveNotFound() {
  return (
    <main className={styles.wrap}>
      <p className={styles.wordmark}>Santa Protocol</p>
      <h1>No game with that code</h1>
      <p>0 players on this board. Check the code, or open the labelled MOCK preview.</p>
      <Link className={styles.linkButton} href="/live/MOCK">
        MOCK preview
      </Link>
      <LegalLinks className="mt-8" />
    </main>
  );
}
