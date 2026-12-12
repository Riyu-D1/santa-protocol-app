import { after, NextResponse } from "next/server";
import { shouldAnswerGroupMessage } from "@/lib/agents/conductor";
import { normaliseWebhookPayload } from "@/lib/linq/normalise";
import { handleLinqWebhook } from "@/lib/linq/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isGeneratedGroupReplyHotPath(rawBody: string): boolean {
  try {
    const normalised = normaliseWebhookPayload(JSON.parse(rawBody));
    return normalised.kind === "message" && normalised.isGroup && shouldAnswerGroupMessage(normalised.text);
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  const result = await handleLinqWebhook(rawBody, request.headers, {
    processInline: isGeneratedGroupReplyHotPath(rawBody),
    schedule: after
  });
  return NextResponse.json(result.body, { status: result.status });
}
