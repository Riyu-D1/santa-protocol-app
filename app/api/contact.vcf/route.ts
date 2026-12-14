import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { santaLineNumber } from "@/lib/linq/invite";
import { readSantaAvatar } from "@/lib/linq/invite.server";
import { buildSantaVCard } from "./vcard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Contact photos only render as a tiny avatar, so the card embeds a small
 * pre-compressed JPEG instead of the full-resolution portrait.
 */
async function readContactPhoto(): Promise<Buffer | null> {
  try {
    const small = await readFile(join(process.cwd(), "public", "agents", "santa-contact.jpg"));
    if (small.length > 0) return small;
  } catch {
    // fall through to the full portrait
  }
  return readSantaAvatar();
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
  const phone = santaLineNumber();
  if (!phone) {
    return NextResponse.json({ error: "santa_line_not_configured" }, { status: 503 });
  }

  const avatar = await readContactPhoto();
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
