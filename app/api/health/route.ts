import { NextResponse } from "next/server";
import { databaseBackend } from "@/lib/db/client";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({
    ok: true,
    gitSha: process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GIT_SHA ?? "local",
    rehearsal: process.env.LINQ_REHEARSAL === "true",
    database: databaseBackend()
  });
}
