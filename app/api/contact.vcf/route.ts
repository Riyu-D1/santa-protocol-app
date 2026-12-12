import { NextResponse } from "next/server";
import { santaLineNumber } from "@/lib/linq/invite";
import { readSantaAvatar } from "@/lib/linq/invite.server";
import { buildSantaVCard } from "./vcard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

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
  const phone = santaLineNumber();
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
