import { createHmac } from "node:crypto";

const INGEST_URL = "https://app.merryshipmas.com/api/v1/public/users";
const DEFAULT_PROJECT_ID = "santa-protocol";

export function trackShipmasUser(sender: string) {
  const key = (process.env.MS_INGEST_KEY || "").trim();
  const raw = String(sender || "").trim();
  if (!key || !raw) return Promise.resolve();
  const projectId = (process.env.MS_PROJECT_ID || "").trim() || DEFAULT_PROJECT_ID;
  const digest = createHmac("sha256", key).update(`${projectId}:linq:${raw}`).digest("hex");
  return fetch(INGEST_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-MS-Ingest-Key": key },
    body: JSON.stringify({ project_id: projectId, channel: "linq", hashed_person_id: `u_${digest.slice(0, 24)}` }),
    signal: AbortSignal.timeout(3000),
    redirect: "error",
  }).catch((error: unknown) => {
    console.warn("[track] shipmas ingest failed", { error: error instanceof Error ? error.name : "unknown" });
  });
}
