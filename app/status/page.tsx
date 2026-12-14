import Link from "next/link";
import { databaseBackend, getDatabaseClient } from "@/lib/db/client";
import styles from "./status.module.css";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Status",
  description: "Live service health and database-backed counts for Santa Protocol.",
  alternates: { canonical: "/status" }
};

interface CountRow {
  label: string;
  value: number | null;
}

const EMPTY_ROWS: CountRow[] = [
  { label: "games", value: null },
  { label: "games (demo)", value: null },
  { label: "players", value: null },
  { label: "messages", value: null },
  { label: "outbox", value: null },
  { label: "webhook events", value: null }
];

async function loadCounts(): Promise<{ rows: CountRow[]; ok: boolean; backend: "fake" | "supabase" }> {
  const backend = databaseBackend();
  try {
    const db = getDatabaseClient();
    const [gamesAll, gamesDemo, players, messages, outbox, webhookEvents] = await Promise.all([
      db.count("games"),
      db.count("games", [{ column: "is_demo", operator: "eq", value: true }]),
      db.count("players"),
      db.count("messages"),
      db.count("outbox"),
      db.count("webhook_events")
    ]);
    return {
      rows: [
        { label: "games", value: gamesAll },
        { label: "games (demo)", value: gamesDemo },
        { label: "players", value: players },
        { label: "messages", value: messages },
        { label: "outbox", value: outbox },
        { label: "webhook events", value: webhookEvents }
      ],
      ok: true,
      backend
    };
  } catch {
    return { rows: EMPTY_ROWS, ok: false, backend };
  }
}

export default async function StatusPage() {
  const { rows, ok, backend } = await loadCounts();
  const sha = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GIT_SHA ?? "local";
  const demo = backend === "fake";

  return (
    <main className={styles.wrap}>
      <header className={styles.header}>
        <p className={styles.wordmark}>Santa Protocol</p>
        <h1 className={styles.title}>Status</h1>
      </header>

      <section className={styles.card} aria-label="Health">
        <h2>Health</h2>
        <dl className={styles.grid}>
          <dt>App</dt>
          <dd className={styles.ok}>up</dd>
          <dt>Database</dt>
          <dd className={ok ? styles.ok : styles.bad}>{ok ? "reachable" : "unavailable"}</dd>
          <dt>Backend</dt>
          <dd>{demo ? "in-memory (DEMO/local)" : "supabase"}</dd>
          <dt>Commit</dt>
          <dd>{sha.slice(0, 12)}</dd>
        </dl>
      </section>

      <section className={styles.card} aria-label="Counts">
        <h2>Counts</h2>
        {demo ? (
          <p className={styles.demo}>DEMO/local in-memory database. These are not real user metrics.</p>
        ) : null}
        {!ok ? <p className={styles.bad}>Database unavailable. Counts cannot be read.</p> : null}
        <dl className={styles.grid}>
          {rows.map((row) => (
            <div key={row.label} className={styles.pair}>
              <dt>{row.label}</dt>
              <dd>{row.value === null ? "—" : row.value}</dd>
            </div>
          ))}
        </dl>
        <p className={styles.muted}>
          Counts come straight from the configured database. No phone numbers, message text or assignment pairs are
          shown.
        </p>
      </section>

      <p className={styles.muted}>
        <Link href="/">Home</Link> · <Link href="/live">Live board</Link>
      </p>
    </main>
  );
}
