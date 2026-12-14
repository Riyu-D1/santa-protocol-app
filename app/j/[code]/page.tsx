import type { Metadata } from "next";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { cache } from "react";
import { buildJoinSmsHref, santaLineNumber } from "@/lib/linq/invite";
import { formatPhone } from "@/app/(site)/sms";
import { santaAvatarExists, santaAvatarPublicPath } from "@/lib/linq/invite.server";
import { AutoOpenSms } from "./auto-open-sms";
import { canJoinGame, readInviteGame } from "./invite-data";
import { InvitePageView, InviteUnavailable } from "./invite-view";

export const dynamic = "force-dynamic";

const readInvite = cache((code: string) => readInviteGame(code));

async function qrDataUrlFor(text: string): Promise<string | null> {
  try {
    return await QRCode.toDataURL(text, {
      margin: 1,
      width: 320,
      errorCorrectionLevel: "M",
      color: { dark: "#111111", light: "#ffffff" }
    });
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const result = await readInvite(code);

  if (result.status !== "found") {
    return {
      title: "Join Secret Santa",
      description: "Text JOIN to Santa to join your Secret Santa game."
    };
  }

  const players = result.game.playerCount === 1 ? "player" : "players";
  const title = `Join ${result.game.name}`;
  const count = `${result.game.playerCount} ${players} joined.`;
  const description = canJoinGame(result.game.state)
    ? `${count} Text JOIN ${result.game.code} to Santa.`
    : result.game.state === "DRAFT"
      ? `${count} This game is not open yet.`
      : `${count} This game has already started, so joining is closed.`;
  return {
    title,
    description,
    alternates: { canonical: `/j/${result.game.code}` },
    openGraph: {
      title,
      description,
      type: "website",
      locale: "en_GB",
      siteName: "Santa Protocol",
      url: `/j/${result.game.code}`
    },
    twitter: {
      card: "summary_large_image",
      title,
      description
    }
  };
}

export default async function JoinPage({
  params
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const result = await readInvite(code);

  if (result.status === "not-found") notFound();
  if (result.status === "unavailable") return <InviteUnavailable />;

  const joinOpen = canJoinGame(result.game.state);
  const joinNumber = process.env.NEXT_PUBLIC_JOIN_NUMBER;
  const smsHref = joinOpen ? buildJoinSmsHref(joinNumber, result.game.code) : null;
  const formattedNumber = smsHref && joinNumber ? formatPhone(joinNumber) : null;
  const contactHref = santaLineNumber() ? "/api/contact.vcf" : null;
  const avatarUrl = santaAvatarExists() ? santaAvatarPublicPath() : null;
  const qrDataUrl = smsHref ? await qrDataUrlFor(smsHref) : null;

  return (
    <>
      <InvitePageView
        game={result.game}
        joinOpen={joinOpen}
        smsHref={smsHref}
        qrDataUrl={qrDataUrl}
        joinNumber={formattedNumber}
        contactHref={contactHref}
        avatarUrl={avatarUrl}
      />
      {smsHref ? <AutoOpenSms href={smsHref} /> : null}
    </>
  );
}
