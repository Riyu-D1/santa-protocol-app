import QRCode from "qrcode";
import { loadLiveCounts } from "./(site)/counts";
import { LandingView } from "./(site)/landing-view";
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
  const origin = await readRequestOrigin();
  // Referral marketing hook: off by default, re-enable with LANDING_REFERRAL=true.
  const referralName =
    process.env.LANDING_REFERRAL === "true" ? await loadReferralName(ref, origin) : null;
  const joinNumber = readJoinNumber(process.env.NEXT_PUBLIC_JOIN_NUMBER);
  const smsHref = joinNumber ? buildSmsHref(joinNumber) : null;
  const counts = await loadLiveCounts();

  return (
    <LandingView
      smsHref={smsHref}
      qrDataUrl={smsHref ? await qrDataUrl(smsHref) : null}
      maskedNumber={joinNumber ? maskPhone(joinNumber) : null}
      joinNumber={joinNumber}
      referralName={referralName}
      counts={counts}
    />
  );
}
