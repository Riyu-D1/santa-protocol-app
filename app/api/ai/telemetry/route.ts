import { formatNebiusBadgeText } from "../../../../components/nebius/format";
import { lastTelemetry } from "../../../../lib/ai";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: Request): Response {
  const raw = new URL(request.url).searchParams.get("n");
  const parsed = raw === null ? 20 : Number(raw);
  const telemetry = lastTelemetry(Number.isFinite(parsed) ? parsed : 0);
  const latest = telemetry[0] ?? null;
  return Response.json({
    telemetry,
    badge: formatNebiusBadgeText(latest)
  });
}
