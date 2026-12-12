import { NextResponse } from "next/server";
import { readJoinInfo, unavailableJoinInfo } from "./read";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const ref = new URL(request.url).searchParams.get("ref");
  try {
    const body = await readJoinInfo(ref);
    return NextResponse.json(body);
  } catch {
    return NextResponse.json(unavailableJoinInfo());
  }
}
