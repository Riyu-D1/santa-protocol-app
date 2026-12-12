import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { buildJoinSmsHref, maskPhone } from "@/lib/linq/invite";
import { santaAvatarExists, santaAvatarPublicPath } from "@/lib/linq/invite.server";
import { AutoOpenSms } from "./auto-open-sms";
import { readInviteGame } from "./invite-data";
import { InvitePageView, InviteUnavailable } from "./invite-view";

export const dynamic = "force-dynamic";

const readInvite = cache((code: string) => readInviteGame(code));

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
  const description = `${result.game.playerCount} ${players} joined. Text JOIN ${result.game.code} to Santa.`;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website"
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

  const joinNumber = process.env.NEXT_PUBLIC_JOIN_NUMBER;
  const smsHref = buildJoinSmsHref(joinNumber, result.game.code);
  const maskedNumber = smsHref && joinNumber ? maskPhone(joinNumber) : null;
  const avatarUrl = santaAvatarExists() ? santaAvatarPublicPath() : null;

  return (
    <>
      <InvitePageView game={result.game} smsHref={smsHref} maskedNumber={maskedNumber} avatarUrl={avatarUrl} />
      {smsHref ? <AutoOpenSms href={smsHref} /> : null}
    </>
  );
}
