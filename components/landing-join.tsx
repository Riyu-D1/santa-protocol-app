type LandingJoinProps = {
  smsHref: string | null;
  qrDataUrl: string | null;
  joinNumber: string | null;
  referralName: string | null;
};

export function LandingJoin({ smsHref, qrDataUrl, joinNumber, referralName }: LandingJoinProps) {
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
            <JoinDetail joinNumber={joinNumber} />
          </p>
          <div data-testid="join-steps" className="mt-4 max-w-md space-y-2 text-base leading-6 text-ink">
            <p>
              <span className="font-medium">Hosting?</span> Tap the button once and text{" "}
              <span className="whitespace-nowrap font-mono" translate="no">
                JOIN
              </span>{" "}
              — Santa texts back your game code. Friends join by texting{" "}
              <span className="whitespace-nowrap font-mono" translate="no">
                JOIN
              </span>{" "}
              with that code.
            </p>
            <p>
              <span className="font-medium">Joining a friend?</span> Text{" "}
              <span className="whitespace-nowrap font-mono" translate="no">
                JOIN ABCD
              </span>{" "}
              with their game code. If they share the invite link, its QR code pre-fills the message, so there is
              nothing to type.
            </p>
          </div>
        </div>
        <QrBlock smsHref={smsHref} qrDataUrl={qrDataUrl} />
      </div>
    </div>
  );
}

function NumberLine({ value }: { value: string }) {
  return <span className="whitespace-nowrap font-mono text-xl font-semibold tracking-tight text-ink sm:text-2xl">{value}</span>;
}

function JoinDetail({ joinNumber }: { joinNumber: string | null }) {
  if (!joinNumber) {
    return <>The Santa line is not published on this deploy.</>;
  }
  return (
    <>
      No app, no sign-up. Opens a text to <NumberLine value={joinNumber} /> with{" "}
      <span className="whitespace-nowrap font-mono text-ink" translate="no">
        JOIN
      </span>
      .
    </>
  );
}

function QrBlock({ smsHref, qrDataUrl }: { smsHref: string | null; qrDataUrl: string | null }) {
  const frame = "flex size-44 items-center justify-center rounded-control border border-line bg-snow p-2";
  const caption = (
    <p className="mt-2 max-w-44 text-center text-sm leading-5 text-grey">
      Scan to text <span className="font-mono text-ink">JOIN</span> and start a game as host
    </p>
  );

  if (smsHref && qrDataUrl) {
    return (
      <div data-testid="landing-qr">
        <a href={smsHref} aria-label="QR code that texts the Santa line" className={`${frame} landing-link mx-auto`}>
          {/* Data-URL QR. next/image does not optimise these. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qrDataUrl} alt="" width={256} height={256} className="h-auto w-full" />
        </a>
        {caption}
      </div>
    );
  }

  return (
    <div data-testid="landing-qr">
      <div className={frame} role="img" aria-label="QR code appears when the Santa line is published">
        <p className="px-2 text-center font-mono text-xs uppercase leading-5 tracking-[0.04em] text-grey">
          QR pending
        </p>
      </div>
      {caption}
    </div>
  );
}
