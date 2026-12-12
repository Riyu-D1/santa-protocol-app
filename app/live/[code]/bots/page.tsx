import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BotGallery } from "../../_components/workshop/bots/BotGallery";
import liveStyles from "../../live.module.css";

export const metadata: Metadata = {
  title: "Bot gallery · Dev · Santa Protocol",
  description: "Developer preview of the ElfBot workshop agents in every state. No game data.",
  robots: { index: false, follow: false }
};

export default async function BotsDevPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  // Private folders (`_dev`) are not routable, so the dev preview hangs off the
  // dynamic [code] segment instead: only the exact code "_dev" resolves.
  if (decodeURIComponent(code) !== "_dev") notFound();

  return (
    <main className={liveStyles.wrap}>
      <BotGallery />
    </main>
  );
}
