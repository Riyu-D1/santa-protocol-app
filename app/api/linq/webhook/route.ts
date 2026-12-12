import { NextResponse } from "next/server";
import { handleLinqWebhook } from "@/lib/linq/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const result = await handleLinqWebhook(rawBody, request.headers, {
    processInline: true
  });
  return NextResponse.json(result.body, { status: result.status });
}
