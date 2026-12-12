import { createHmac } from "node:crypto";

export function trackShipmasUser(sender: string) {
  const key = (process.env.MS_INGEST_KEY || "").trim();
  const raw = String(sender || "").trim();
  if (!key || !raw) return Promise.resolve();
  const digest = createHmac("sha256", key).update(`santa-protocol:linq:${raw}`).digest("hex");
  return fetch("https://app.merryshipmas.com/api/v1/public/users", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-MS-Ingest-Key": key },
    body: JSON.stringify({ project_id: "santa-protocol", channel: "linq", hashed_person_id: `u_${digest.slice(0, 24)}` }),
    signal: AbortSignal.timeout(3000),
    redirect: "error",
  }).catch(() => {});
}
