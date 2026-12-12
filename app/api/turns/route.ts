import { NextResponse } from "next/server";
import { getDatabaseClient, type DatabaseClient } from "@/lib/db/client";
import { messageSchema, type Message } from "@/lib/types/database";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TURN_LIMIT = 5;
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_PATTERN = /(?<![\w@])(?:\+?\d|\(\d)(?:[\s().-]*\d){6,14}(?![\w@])/g;

export interface PublicTurn {
  id: string;
  direction: Message["direction"];
  kind: Message["kind"];
  agent: Message["agent"];
  body: string;
  createdAt: string;
}

export function redactContactDetails(text: string): string {
  return text.replace(EMAIL_PATTERN, "[redacted-email]").replace(PHONE_PATTERN, "[redacted-phone]");
}

function publicTurn(message: Message): PublicTurn {
  return {
    id: message.id,
    direction: message.direction,
    kind: message.kind,
    agent: message.agent,
    body: redactContactDetails(message.body_redacted),
    createdAt: message.created_at
  };
}

export async function readTurns(client: DatabaseClient): Promise<PublicTurn[]> {
  const rows = await client.selectMany("messages", {
    orderBy: { column: "created_at", ascending: false },
    limit: TURN_LIMIT
  });
  return rows.slice(0, TURN_LIMIT).map((row) => publicTurn(messageSchema.parse(row)));
}

export async function GET() {
  try {
    return NextResponse.json({ turns: await readTurns(getDatabaseClient()) });
  } catch {
    return NextResponse.json({ turns: [], error: "database_unavailable" }, { status: 503 });
  }
}
