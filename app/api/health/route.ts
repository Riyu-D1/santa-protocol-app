import { NextResponse } from "next/server";
import { getDatabaseClient } from "@/lib/db/client";
import { checkHealth } from "@/lib/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let db;
  try {
    db = getDatabaseClient();
  } catch {
    db = undefined;
  }
  const report = await checkHealth({ db });
  return NextResponse.json(report, { status: report.ok ? 200 : 503 });
}
