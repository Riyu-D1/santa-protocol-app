import QRCode from "qrcode";
import { LandingView } from "./(site)/landing-view";
import { loadLiveCounts, loadOpenGameCode } from "./(site)/counts";
import { loadReferralName, readRequestOrigin } from "./(site)/referral";
import { buildSmsHref, maskPhone, readJoinNumber } from "./(site)/sms";

export const dynamic = "force-dynamic";

async function qrDataUrl(text: string): Promise<string | null> {
  try {
    return await QRCode.toDataURL(text, {
      margin: 1,
      width: 256,
      errorCorrectionLevel: "M",
      color: { dark: "#111111", light: "#ffffff" }
    });
  } catch {
    return null;
  }
}

export default async function HomePage({
  searchParams
}: {
  searchParams: Promise<{ ref?: string | string[] }>;
}) {
  const params = await searchParams;
  const ref = typeof params.ref === "string" ? params.ref : undefined;
  const [counts, gameCode, origin] = await Promise.all([loadLiveCounts(), loadOpenGameCode(), readRequestOrigin()]);
  const referralName = await loadReferralName(ref, origin);
  const joinNumber = readJoinNumber(process.env.NEXT_PUBLIC_JOIN_NUMBER);
  const smsHref = joinNumber ? buildSmsHref(joinNumber, gameCode) : null;

  return (
    <LandingView
      smsHref={smsHref}
      qrDataUrl={smsHref ? await qrDataUrl(smsHref) : null}
      maskedNumber={joinNumber ? maskPhone(joinNumber) : null}
      gameCode={gameCode}
      counts={counts}
      referralName={referralName}
    />
  );
}
