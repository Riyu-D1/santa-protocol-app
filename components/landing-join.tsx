import Link from "next/link";

type LandingJoinProps = {
  smsHref: string | null;
  qrDataUrl: string | null;
  maskedNumber: string | null;
  joinNumber: string | null;
  referralName: string | null;
};

export function LandingJoin({ smsHref, qrDataUrl, maskedNumber, joinNumber, referralName }: LandingJoinProps) {
  return (
    <div className="mt-8">
      {referralName ? (
        <p data-testid="referral-line" className="mb-4 max-w-xl text-base leading-6 text-ink">
          Started from {referralName}&apos;s group
        </p>
      ) : null}
      <div className="flex flex-col items-start gap-6 sm:flex-row sm:items-center">
        <div className="max-w-md">
          {smsHref ? (
            <a
              href={smsHref}
              data-testid="join-link"
              className="landing-cta inline-flex min-h-12 items-center justify-center rounded-full bg-red-signal px-6 text-base font-medium text-snow"
            >
              Text JOIN to Santa
            </a>
          ) : (
            <p
              className="landing-cta inline-flex min-h-12 items-center justify-center rounded-full bg-red-signal px-6 text-base font-medium text-snow"
              role="note"
            >
              Text JOIN to Santa
            </p>
          )}
          <p className="mt-4 max-w-md text-base leading-6 text-grey">
            <JoinDetail maskedNumber={maskedNumber} joinNumber={joinNumber} />
          </p>
          <p data-testid="join-steps" className="mt-3 max-w-md text-base leading-6 text-ink">
            Only one person taps the button and becomes the host. Everyone else uses the link or code the host shares and texts{" "}
            <span className="whitespace-nowrap font-mono" translate="no">
              JOIN
            </span>{" "}
            with the code the host is sent, like{" "}
            <span className="whitespace-nowrap font-mono" translate="no">
              JOIN ABC234
            </span>
            . Works on iPhone and Android.
          </p>
          <p
            data-testid="opt-in-disclosure"
            className="mt-4 max-w-md border-t border-line pt-3 text-sm leading-6 text-grey"
          >
            Santa Protocol is a text-message Secret Santa organiser. Tapping the button opens your messaging app; by
            sending JOIN you agree to receive game messages for that Secret Santa (a handful per game). Message and
            data rates may apply. Reply STOP to opt out at any time, HELP for help. Read our{" "}
            <Link href="/privacy" className="landing-link underline decoration-line underline-offset-4">
              privacy notice
            </Link>{" "}
            and{" "}
            <Link href="/terms" className="landing-link underline decoration-line underline-offset-4">
              terms
            </Link>
            .
          </p>
        </div>
        <QrBlock smsHref={smsHref} qrDataUrl={qrDataUrl} />
      </div>
    </div>
  );
}

function MaskedLine({ value }: { value: string }) {
  return <span className="whitespace-nowrap font-mono text-ink">{value}</span>;
}

function JoinDetail({ maskedNumber, joinNumber }: { maskedNumber: string | null; joinNumber: string | null }) {
  if (!maskedNumber || !joinNumber) {
    return <>The Santa line is not published on this deploy.</>;
  }
  return (
    <>
      No app, no sign-up. Opens a text to <MaskedLine value={maskedNumber} /> with{" "}
      <span className="whitespace-nowrap font-mono text-ink" translate="no">
        JOIN
      </span>
      . If the button doesn&apos;t open your messages, copy{" "}
      <span className="whitespace-nowrap font-mono text-ink" translate="no">
        {joinNumber}
      </span>{" "}
      and text JOIN to it yourself.
    </>
  );
}

function QrBlock({ smsHref, qrDataUrl }: { smsHref: string | null; qrDataUrl: string | null }) {
  const frame = "flex size-36 items-center justify-center rounded-control border border-line bg-snow p-2";

  if (smsHref && qrDataUrl) {
    return (
      <a href={smsHref} aria-label="QR code that texts the Santa line" className={`${frame} landing-link`}>
        {/* Data-URL QR. next/image does not optimise these. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qrDataUrl} alt="" width={128} height={128} className="size-32" />
      </a>
    );
  }

  return (
    <div className={frame} role="img" aria-label="QR code appears when the Santa line is published">
      <p className="px-2 text-center font-mono text-xs uppercase leading-5 tracking-[0.04em] text-grey">QR pending</p>
    </div>
  );
}
