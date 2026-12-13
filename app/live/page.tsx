import Link from "next/link";
import { LegalLinks } from "@/components/legal-links";
import { CodeForm } from "./_components/CodeForm";
import styles from "./live.module.css";

export const dynamic = "force-dynamic";

export default function LiveIndexPage() {
  return (
    <main className={styles.wrap}>
      <header className={styles.header}>
        <div>
          <p className={styles.wordmark}>Santa Protocol</p>
          <h1 className={styles.pageTitle}>Live board</h1>
        </div>
      </header>
      <p>
        Every game&apos;s live board is private: the host gets a secret link when the game starts. If you have a code but
        no link, ask your host — boards are never listed publicly.
      </p>
      <div className={styles.stack}>
        <section className={styles.card}>
          <h2>Open your game</h2>
          <CodeForm />
        </section>
        <section className={styles.card} aria-label="Demo">
          <h2>See a demo</h2>
          <p className={styles.muted}>
            A clearly labelled <strong>DEMO</strong> scene with made-up players — nothing here is a real game.
          </p>
          <div className={styles.links}>
            <Link href="/live/MOCK">Demo board</Link>
            <Link href="/live/MOCK?moment=reveal">Demo finish</Link>
          </div>
        </section>
      </div>
      <LegalLinks className="mt-8" />
    </main>
  );
}
