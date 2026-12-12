import { LandingJoin } from "@/components/landing-join";
import { LandingPhoneMock } from "@/components/landing-phone-mock";
import Link from "next/link";
import { agents, steps } from "./agents";
import { formatCount, type LiveCounts } from "./counts";

export type LandingViewProps = {
  smsHref: string | null;
  qrDataUrl: string | null;
  maskedNumber: string | null;
  gameCode: string | null;
  counts: LiveCounts;
  referralName: string | null;
};

export function LandingView({
  smsHref,
  qrDataUrl,
  maskedNumber,
  gameCode,
  counts,
  referralName
}: LandingViewProps) {
  return (
    <>
      <a
        href="#content"
        className="landing-link sr-only focus:not-sr-only focus:absolute focus:left-5 focus:top-4 focus:z-10 focus:bg-snow focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <main id="content">
        <section className="dot-grid relative" aria-labelledby="wordmark">
          <div className="mx-auto flex min-h-dvh max-w-page flex-col justify-center px-5 py-16 md:px-10">
            <div className="landing-enter">
              <h1
                id="wordmark"
                translate="no"
                className="font-doto text-[44px] font-semibold uppercase leading-[0.95] tracking-normal sm:text-6xl md:text-[72px]"
              >
                <span className="block">Santa</span>
                <span className="inline-flex items-center gap-3 sm:gap-4">
                  Protocol
                  <span className="inline-block size-2.5 rounded-full bg-red-signal sm:size-3.5" aria-hidden="true" />
                </span>
              </h1>
              <p className="mt-6 max-w-xl text-pretty text-lg leading-7 text-ink md:text-xl">
                Seven agents run your Secret Santa in iMessage.
              </p>
              <LandingJoin
                smsHref={smsHref}
                qrDataUrl={qrDataUrl}
                maskedNumber={maskedNumber}
                gameCode={gameCode}
                referralName={referralName}
              />
            </div>
          </div>
        </section>

        <section className="bg-paper" aria-labelledby="how-heading">
          <div className="mx-auto grid max-w-page items-center gap-12 px-5 py-16 md:px-10 md:py-24 lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-16">
            <div>
              <h2 id="how-heading" className="text-2xl font-medium tracking-[-0.02em] text-ink md:text-3xl">
                How it works
              </h2>
              <ol className="mt-10 space-y-8">
                {steps.map((step) => (
                  <li key={step.numeral} className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-4">
                    <span className="font-doto text-4xl font-medium leading-none tabular-nums">{step.numeral}</span>
                    <div>
                      <h3 className="text-lg font-medium tracking-[-0.02em]">{step.title}</h3>
                      <p className="mt-2 max-w-md text-base leading-6 text-grey">{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <LandingPhoneMock />
          </div>
        </section>

        <section className="bg-snow" aria-labelledby="agents-heading">
          <div className="mx-auto max-w-page px-5 py-16 md:px-10 md:py-24">
            <h2 id="agents-heading" className="text-2xl font-medium tracking-[-0.02em] md:text-3xl">
              The seven agents
            </h2>
            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {agents.map((agent) => (
                <li key={agent.name} className="rounded-card border border-line bg-snow p-4">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-mono text-sm font-medium uppercase tracking-[0.05em]">{agent.name}</h3>
                    <span
                      className={`size-2 shrink-0 rounded-full ${agent.signal ? "bg-red-signal" : "border border-ink"}`}
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-4 text-base leading-6 text-grey">{agent.body}</p>
                  <p className="sr-only">{agent.signal ? "Signal on." : "Standing by."}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="bg-paper" aria-labelledby="live-heading">
          <div className="mx-auto max-w-page px-5 py-16 md:px-10 md:py-24">
            <div className="flex items-center gap-3">
              <span className="size-2 rounded-full bg-red-signal" aria-hidden="true" />
              <h2 id="live-heading" className="font-doto text-sm font-medium uppercase leading-none tracking-normal">
                Live
              </h2>
            </div>
            <p className="mt-4 max-w-xl text-base leading-6 text-grey">Games and players recorded on the line.</p>
            <dl className="mt-10 grid max-w-3xl grid-cols-2 gap-8">
              <Count term="Games" testId="live-games" value={counts.games} read={counts.read} />
              <Count term="Players" testId="live-players" value={counts.players} read={counts.read} />
            </dl>
          </div>
        </section>
      </main>
      <footer className="border-t border-line bg-snow">
        <div className="mx-auto flex max-w-page flex-col gap-4 px-5 py-8 text-base leading-6 text-grey md:flex-row md:items-center md:justify-between md:px-10">
          <p>Not affiliated with Apple.</p>
          <p>Doto, Geist and Geist Mono, SIL Open Font License.</p>
          <Link href="/live" className="landing-link underline decoration-line underline-offset-4">
            Live board
          </Link>
        </div>
      </footer>
    </>
  );
}

function Count({ term, value, read, testId }: { term: string; value: number; read: boolean; testId: string }) {
  return (
    <div>
      <dt className="font-mono text-xs font-medium uppercase tracking-[0.05em] text-grey">{term}</dt>
      <dd data-testid={testId} className="mt-3 font-doto text-6xl font-medium tabular-nums leading-none md:text-7xl">
        {formatCount(read ? value : 0)}
      </dd>
      {read ? null : (
        <p className="mt-3 font-mono text-xs font-medium uppercase tracking-[0.05em] text-grey">Unread</p>
      )}
    </div>
  );
}
