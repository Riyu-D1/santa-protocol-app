import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PropLineup } from "../../_components/workshop/models/PropLineup";
import liveStyles from "../../live.module.css";

export const metadata: Metadata = {
  title: "Prop lineup · Dev",
  description: "Developer preview of the workshop-props.glb library pieces. No game data.",
  robots: { index: false, follow: false }
};

export default async function PropsDevPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const enabled = process.env.NODE_ENV !== "production" || process.env.LIVE_DEV_PREVIEWS === "true";
  if (!enabled || decodeURIComponent(code) !== "_dev") notFound();

  return (
    <main className={liveStyles.wrap}>
      <PropLineup />
    </main>
  );
}
