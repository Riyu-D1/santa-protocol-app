import { NextResponse } from "next/server";
import { readSantaAvatar } from "@/lib/linq/invite.server";
import { buildSantaVCard } from "./vcard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const E164 = /^\+[1-9]\d{1,14}$/;

function validPhone(...values: Array<string | undefined>): string | null {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed && E164.test(trimmed)) return trimmed;
  }
  return null;
}

function validAppUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export async function GET() {
  const phone = validPhone(process.env.LINQ_FROM_NUMBER, process.env.NEXT_PUBLIC_JOIN_NUMBER);
  if (!phone) {
    return NextResponse.json({ error: "santa_line_not_configured" }, { status: 503 });
  }

  const avatar = await readSantaAvatar();
  const card = buildSantaVCard({
    phone,
    url: validAppUrl(process.env.NEXT_PUBLIC_APP_URL),
    photo: avatar ? { data: avatar, type: "JPEG" } : null
  });

  return new Response(card, {
    status: 200,
    headers: {
      "content-type": "text/vcard; charset=utf-8",
      "content-disposition": 'attachment; filename="santa.vcf"',
      "cache-control": "no-store"
    }
  });
}
