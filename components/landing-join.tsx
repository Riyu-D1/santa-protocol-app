type LandingJoinProps = {
  smsHref: string | null;
  qrDataUrl: string | null;
  maskedNumber: string | null;
  gameCode: string | null;
  referralName: string | null;
};

export function LandingJoin({ smsHref, qrDataUrl, maskedNumber, gameCode, referralName }: LandingJoinProps) {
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
              Text JOIN to start
            </a>
          ) : (
            <p
              className="landing-cta inline-flex min-h-12 items-center justify-center rounded-full bg-red-signal px-6 text-base font-medium text-snow"
              role="note"
            >
              Text JOIN to start
            </p>
          )}
          <p className="mt-4 max-w-md text-base leading-6 text-grey">
            <JoinDetail maskedNumber={maskedNumber} gameCode={gameCode} />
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

function JoinDetail({ maskedNumber, gameCode }: { maskedNumber: string | null; gameCode: string | null }) {
  if (!maskedNumber) {
    return <>The Santa line is not published on this deploy.</>;
  }
  if (!gameCode) {
    return (
      <>
        No game is open. The text says JOIN to <MaskedLine value={maskedNumber} />.
      </>
    );
  }
  return (
    <>
      Opens a text to <MaskedLine value={maskedNumber} /> with{" "}
      <span className="whitespace-nowrap font-mono text-ink" translate="no">
        JOIN {gameCode}
      </span>
      .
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
