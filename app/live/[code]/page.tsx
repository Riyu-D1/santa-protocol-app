import { notFound } from "next/navigation";
import { momentFromUrl, readLive } from "@/app/api/dashboard/_lib/read-live";
import { LiveBoard } from "../_components/LiveBoard";
import { isMockCode } from "../_lib/public-view";
import styles from "../live.module.css";

export const dynamic = "force-dynamic";

export default async function LiveGamePage({
  params,
  searchParams
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ moment?: string; preview?: string; k?: string }>;
}) {
  const { code } = await params;
  const query = await searchParams;
  const moment = momentFromUrl(query.moment ?? null);
  const decoded = decodeURIComponent(code);
  const result = await readLive(decoded, moment, query.k ?? null);

  if (!result.ok && result.status === 404) notFound();

  if (!result.ok) {
    return (
      <main className={styles.wrap}>
        <p className={styles.wordmark}>Santa Protocol</p>
        <h1>Live board unavailable</h1>
        <p>The database is not configured. Counts stay at 0. The labelled MOCK preview is at /live/MOCK.</p>
      </main>
    );
  }

  return (
    <main>
      <LiveBoard initial={result.view} moment={moment} viewerToken={query.k ?? null} lobbyPreview={isMockCode(decoded) && query.preview === "lobby"} />
    </main>
  );
}
