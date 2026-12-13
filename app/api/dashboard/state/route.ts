import { NextResponse } from "next/server";
import { momentFromUrl, readLive } from "../_lib/read-live";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("game");
  if (!code) {
    return NextResponse.json({ error: "game_required" }, { status: 400 });
  }

  const result = await readLive(code, momentFromUrl(url.searchParams.get("moment")), url.searchParams.get("k"));
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.view);
}
