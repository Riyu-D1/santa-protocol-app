import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import type { InviteGame } from "./invite-data";

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="dot-grid min-h-dvh bg-snow text-ink">
      <div className="mx-auto flex min-h-dvh max-w-page flex-col px-5 py-6 md:px-10">
        <header className="flex items-center gap-3" aria-label="Santa Protocol">
          <span className="size-2 rounded-full bg-red-signal" aria-hidden="true" />
          <p className="font-doto text-sm font-medium uppercase leading-none tracking-normal">Santa Protocol</p>
        </header>
        <div className="flex flex-1 items-center justify-center py-10">{children}</div>
      </div>
    </main>
  );
}

function Avatar({ avatarUrl }: { avatarUrl: string | null }) {
  if (avatarUrl) {
    return (
      <Image
        src={avatarUrl}
        alt=""
        width={96}
        height={96}
        priority
        className="size-24 rounded-full border border-line object-cover"
      />
    );
  }

  return (
    <div
      className="flex size-24 items-center justify-center rounded-full border border-line bg-paper text-6xl"
      role="img"
      aria-label="Santa"
    >
      🎅
    </div>
  );
}

function playerLabel(count: number): string {
  return count === 1 ? "player" : "players";
}

function closedJoinCopy(game: InviteGame): string {
  if (game.state === "DRAFT") return "This game is not open yet.";
  return "This game has already started, so joining is closed.";
}

export function InvitePageView({
  game,
  joinOpen,
  smsHref,
  qrDataUrl,
  maskedNumber,
  contactHref,
  avatarUrl
}: {
  game: InviteGame;
  joinOpen: boolean;
  smsHref: string | null;
  qrDataUrl: string | null;
  maskedNumber: string | null;
  contactHref: string | null;
  avatarUrl: string | null;
}) {
  return (
    <Shell>
      <section
        aria-labelledby="invite-title"
        className="w-full max-w-md rounded-card border border-line bg-snow p-6 text-center sm:p-8"
      >
        <div className="flex justify-center">
          <Avatar avatarUrl={avatarUrl} />
        </div>
        {game.mock ? (
          <p className="mt-4 font-mono text-xs font-medium uppercase tracking-[0.05em] text-red-deep">MOCK fixture</p>
        ) : null}
        <p className="mt-5 font-mono text-xs font-medium uppercase tracking-[0.05em] text-grey" translate="no">
          Game code {game.code}
        </p>
        <h1 id="invite-title" className="mt-3 text-balance break-words text-3xl font-medium tracking-[-0.02em] text-ink">
          {game.name}
        </h1>
        <div className="mt-8" aria-live="polite">
          <p className="font-doto text-6xl font-medium leading-none tabular-nums">{game.playerCount}</p>
          <p className="mt-2 text-base text-grey">{playerLabel(game.playerCount)} joined</p>
        </div>

        {joinOpen ? (
          smsHref ? (
            <a
              href={smsHref}
              data-testid="join-sms-link"
              className="landing-cta mt-8 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-red-signal px-6 text-base font-medium text-snow"
            >
              Text JOIN to Santa
            </a>
          ) : (
            <p className="mt-8 rounded-full border border-line px-6 py-3 text-base font-medium text-grey" role="note">
              Santa line unavailable
            </p>
          )
        ) : (
          <p className="mt-8 rounded-full border border-line px-6 py-3 text-base font-medium text-grey" role="note">
            {closedJoinCopy(game)}
          </p>
        )}

        {joinOpen ? (
          <p id="join-help" className="mt-4 text-balance text-base leading-6 text-grey">
            {smsHref && maskedNumber ? (
              <>
                Opens a text to <span className="whitespace-nowrap font-mono text-ink">{maskedNumber}</span> with{" "}
                <span className="whitespace-nowrap font-mono text-ink" translate="no">
                  JOIN {game.code}
                </span>{" "}
                filled in.
              </>
            ) : (
              <>The Santa line is not published on this deploy.</>
            )}
          </p>
        ) : null}
        {joinOpen && smsHref ? (
          <p className="mt-3 text-sm leading-6 text-grey">
            On an iPhone, Santa tries to open Messages automatically. If nothing happens, use the button above.
          </p>
        ) : null}
        {joinOpen && smsHref && qrDataUrl ? (
          <figure className="mt-6 border-t border-line pt-6">
            <a
              href={smsHref}
              data-testid="join-qr"
              aria-label={`QR code that texts JOIN ${game.code} to the Santa line`}
              className="landing-link mx-auto flex size-40 items-center justify-center rounded-control border border-line bg-snow p-2"
            >
              {/* Data-URL QR. next/image does not optimise these. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qrDataUrl} alt="" width={320} height={320} className="h-auto w-full" />
            </a>
            <figcaption className="mt-3 text-balance text-sm leading-6 text-grey">
              Joining from another phone? Scan this code — it pre-fills{" "}
              <span className="whitespace-nowrap font-mono text-ink" translate="no">
                JOIN {game.code}
              </span>
              , so there is nothing to type.
            </figcaption>
          </figure>
        ) : null}
        {contactHref ? (
          <a
            href={contactHref}
            download="santa.vcf"
            data-testid="save-contact-link"
            className="landing-link mt-5 inline-flex min-h-11 items-center justify-center text-base font-medium text-ink underline decoration-line underline-offset-4"
          >
            Save Santa to contacts
          </a>
        ) : null}
      </section>
    </Shell>
  );
}

export function InviteUnavailable() {
  return (
    <Shell>
      <section className="w-full max-w-md rounded-card border border-line bg-snow p-6 text-center sm:p-8" role="status">
        <h1 className="text-3xl font-medium tracking-[-0.02em]">Invite unavailable</h1>
        <p className="mt-4 text-base leading-6 text-grey">
          The North Pole terminal cannot reach its records, so this code has not been checked. Try again shortly.
        </p>
      </section>
    </Shell>
  );
}

export function InviteNotFound() {
  return (
    <Shell>
      <section className="w-full max-w-md rounded-card border border-line bg-snow p-6 text-center sm:p-8">
        <p className="font-doto text-5xl font-medium leading-none">404</p>
        <h1 className="mt-4 text-3xl font-medium tracking-[-0.02em]">Game not found</h1>
        <p className="mt-4 text-base leading-6 text-grey">
          Check the code in your invite and try again. Santa cannot find a game with that code.
        </p>
        <Link
          href="/"
          className="landing-link mt-6 inline-flex min-h-11 items-center justify-center text-base font-medium text-ink underline decoration-line underline-offset-4"
        >
          Back to Santa Protocol
        </Link>
      </section>
    </Shell>
  );
}
