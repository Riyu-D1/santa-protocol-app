import { headers } from "next/headers";

const REF_CODE = /^[A-Za-z0-9_-]{4,128}$/;

export function resolveOrigin(
  host: string | null,
  proto: string | null,
  publicUrl: string | undefined
): string | null {
  const local = host !== null && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  if (local) return `http://${host}`;

  if (publicUrl) {
    try {
      const url = new URL(publicUrl);
      if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
    } catch {
      // Fall through to the request host when the public URL is unusable.
    }
  }

  if (!host || !/^[A-Za-z0-9.-]+(:\d+)?$/.test(host)) return null;
  const scheme = proto === "http" || proto === "https" ? proto : "https";
  return `${scheme}://${host}`;
}

export function parseJoinInfoReferral(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  if (record.found !== true) return null;

  let name: unknown;
  if (typeof record.gameName === "string") {
    name = record.gameName;
  } else if (typeof record.game_name === "string") {
    name = record.game_name;
  } else if (record.game && typeof record.game === "object") {
    const game = record.game as Record<string, unknown>;
    if (typeof game.name === "string") name = game.name;
  }

  if (typeof name !== "string") return null;
  const cleaned = name.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  return cleaned.slice(0, 80);
}

export async function readRequestOrigin(): Promise<string | null> {
  const headerList = await headers();
  return resolveOrigin(
    headerList.get("x-forwarded-host") ?? headerList.get("host"),
    headerList.get("x-forwarded-proto"),
    process.env.NEXT_PUBLIC_APP_URL
  );
}

export async function loadReferralName(
  ref: string | undefined,
  origin: string | null,
  fetchImpl: typeof fetch = fetch
): Promise<string | null> {
  if (!ref || !REF_CODE.test(ref) || !origin) return null;

  try {
    const url = new URL("/api/join-info", origin);
    url.searchParams.set("ref", ref);
    const response = await fetchImpl(url, {
      cache: "no-store",
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(2000)
    });
    if (!response.ok) return null;
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) return null;
    return parseJoinInfoReferral(await response.json());
  } catch {
    return null;
  }
}
