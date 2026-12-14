import { LandingDemoEmbed } from "@/components/landing-demo-embed";
import { LandingJoin } from "@/components/landing-join";
import { LandingPhoneMock } from "@/components/landing-phone-mock";
import Image from "next/image";
import Link from "next/link";
import { elves, steps } from "./agents";

export type LandingViewProps = {
  smsHref: string | null;
  qrDataUrl: string | null;
  joinNumber: string | null;
  referralName: string | null;
};

const flakes = [
  { left: "4%", delay: "-1.2s", duration: "13s", size: 4 },
  { left: "12%", delay: "-6s", duration: "16s", size: 3 },
  { left: "19%", delay: "-3.4s", duration: "11s", size: 5 },
  { left: "28%", delay: "-8s", duration: "15s", size: 3 },
  { left: "36%", delay: "-2s", duration: "12s", size: 4 },
  { left: "44%", delay: "-9.5s", duration: "17s", size: 3 },
  { left: "53%", delay: "-4.2s", duration: "14s", size: 5 },
  { left: "61%", delay: "-7s", duration: "12s", size: 3 },
  { left: "69%", delay: "-1.8s", duration: "16s", size: 4 },
  { left: "77%", delay: "-10s", duration: "13s", size: 3 },
  { left: "84%", delay: "-5s", duration: "15s", size: 5 },
  { left: "92%", delay: "-3s", duration: "11s", size: 3 }
];

const faq = [
  {
    question: "Do I need an iPhone?",
    answer:
      "No app is needed. Core commands and replies are plain text; iPhones get richer iMessage polls and effects. Some interactive extras are iMessage-only, so the fullest demo is on iPhones."
  },
  {
    question: "Does everyone need to install anything?",
    answer:
      "No app, no account, no sign-up. The host texts JOIN once, then shares the invite link or QR code. Everyone else just sends a text."
  },
  {
    question: "Who sees my wishlist answers?",
    answer:
      "They stay out of the group chat and are only processed so Santa can coordinate your gift. Nobody ever sees who drew whom, including the host."
  },
  {
    question: "What does it cost?",
    answer:
      "Santa Protocol is a hackathon demo and free to try. Your phone network's normal texting rates apply to the messages you send."
  },
  {
    question: "How do I stop or leave a game?",
    answer: "Text STOP at any time to stop messages, or LEAVE to drop out of a game before the draw."
  }
] as const;

const poweredBy = [
  { name: "Linq", role: "iMessage", labelled: false },
  { name: "Nebius", role: "AI", labelled: false },
  { name: "Luxor", role: "sandbox", labelled: true }
] as const;

export function LandingView({ smsHref, qrDataUrl, joinNumber, referralName }: LandingViewProps) {
  return (
    <>
      <a
        href="#content"
        className="landing-link sr-only focus:not-sr-only focus:absolute focus:left-5 focus:top-4 focus:z-10 focus:bg-snow focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <main id="content">
        <section className="dot-grid relative min-h-dvh overflow-hidden" aria-labelledby="wordmark">
          <div className="landing-snow" aria-hidden="true">
            {flakes.map((flake) => (
              <span
                key={flake.left}
                className="landing-flake"
                style={{
                  left: flake.left,
                  animationDelay: flake.delay,
                  animationDuration: flake.duration,
                  width: flake.size,
                  height: flake.size
                }}
              />
            ))}
          </div>
          <div className="relative z-[1] mx-auto grid max-w-page items-center gap-12 px-5 py-12 md:px-10 md:py-16 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-16 lg:py-20">
            <div className="landing-enter">
              <h1
                id="wordmark"
                translate="no"
                className="font-doto text-[44px] font-semibold uppercase leading-[0.95] tracking-normal sm:text-6xl lg:text-[80px]"
              >
                <span className="block">Santa</span>
                <span className="inline-flex items-center gap-3 sm:gap-4">
                  Protocol
                  <span className="inline-block size-2.5 rounded-full bg-red-signal sm:size-3.5" aria-hidden="true" />
                </span>
              </h1>
              <p className="mt-6 max-w-xl text-pretty text-lg leading-7 text-ink md:text-xl">
                Secret Santa run entirely by AI elves over text message. No app, no sign-up — if you can send a text,
                you can play. On iPhone it gets even cosier with iMessage polls and effects.
              </p>
              <LandingJoin
                smsHref={smsHref}
                qrDataUrl={qrDataUrl}
                joinNumber={joinNumber}
                referralName={referralName}
              />
            </div>
            <LandingPhoneMock />
          </div>
        </section>

        <section className="bg-paper" aria-labelledby="elves-heading">
          <div className="mx-auto max-w-page px-5 py-16 md:px-10 md:py-24">
            <h2 id="elves-heading" className="font-doto text-3xl font-semibold tracking-[-0.03em] text-ink md:text-4xl">
              Meet the elves
            </h2>
            <ul className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              {elves.map((elf) => (
                <li
                  key={elf.name}
                  className="elf-card overflow-hidden rounded-card border border-line bg-snow"
                  style={{ borderTopColor: elf.accent }}
                >
                  <Image
                    src={elf.image}
                    alt={`${elf.name} elf robot in the Santa workshop`}
                    width={640}
                    height={640}
                    sizes="(min-width: 1280px) 200px, (min-width: 640px) 45vw, 100vw"
                    className="aspect-square w-full object-cover"
                  />
                  <div className="p-4">
                    <h3 className="font-mono text-sm font-medium uppercase tracking-[0.05em]">{elf.name}</h3>
                    <p className="mt-3 text-base leading-6 text-grey">{elf.job}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="bg-snow" aria-labelledby="how-heading">
          <div className="mx-auto max-w-page px-5 py-16 md:px-10 md:py-24">
            <h2 id="how-heading" className="font-doto text-3xl font-semibold tracking-[-0.03em] text-ink md:text-4xl">
              How it works
            </h2>
            <ol className="mt-10 grid gap-10 md:grid-cols-3 md:gap-8">
              {steps.map((step) => (
                <li key={step.numeral}>
                  <div className="flex items-center gap-3 text-ink">
                    <StepIcon numeral={step.numeral} />
                    <span className="font-doto text-4xl font-medium leading-none tabular-nums">{step.numeral}</span>
                  </div>
                  <h3 className="mt-4 text-lg font-medium tracking-[-0.02em]">{step.title}</h3>
                  <p className="mt-2 max-w-sm text-base leading-6 text-grey">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="border-y border-line bg-paper" aria-label="Privacy">
          <p className="mx-auto max-w-page px-5 py-10 text-lg leading-7 text-ink md:px-10 md:py-12 md:text-xl">
            Your wishlist stays private. Nobody sees who drew whom. The Guardian agent blocks leaks.
          </p>
        </section>

        <section className="bg-snow" aria-labelledby="demo-heading">
          <div className="mx-auto max-w-page px-5 py-16 md:px-10 md:py-20">
            <h2 id="demo-heading" className="font-doto text-3xl font-semibold tracking-[-0.03em] text-ink md:text-4xl">
              Watch the elves work
            </h2>
            <p className="mt-4 max-w-xl text-base leading-7 text-grey">
              Every game has a live board where the elves scurry around the workshop while they interview, draw and
              reveal. Phone numbers are masked and the pairs are never shown.
            </p>
            <LandingDemoEmbed />
            <div className="mt-4">
              <Link
                href="/live/MOCK"
                data-testid="demo-board-link"
                className="landing-link inline-flex min-h-11 items-center text-base font-medium text-ink underline decoration-line underline-offset-4"
              >
                Open the demo board full screen
              </Link>
            </div>
          </div>
        </section>

        <section className="bg-paper" aria-labelledby="faq-heading">
          <div className="mx-auto max-w-page px-5 py-16 md:px-10 md:py-20">
            <h2 id="faq-heading" className="font-doto text-3xl font-semibold tracking-[-0.03em] text-ink md:text-4xl">
              Questions, answered
            </h2>
            <dl className="mt-10 grid gap-10 md:grid-cols-2 md:gap-8">
              {faq.map((item) => (
                <div key={item.question}>
                  <dt className="text-lg font-medium tracking-[-0.02em] text-ink">{item.question}</dt>
                  <dd className="mt-2 max-w-md text-base leading-6 text-grey">{item.answer}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="bg-snow" aria-labelledby="powered-heading">
          <div className="mx-auto max-w-page px-5 py-16 md:px-10 md:py-20">
            <h2 id="powered-heading" className="text-base leading-6 text-grey">
              Powered by
            </h2>
            <ul className="mt-8 grid gap-8 sm:grid-cols-3">
              {poweredBy.map((mark) => (
                <li key={mark.name} className="border-t border-line pt-4">
                  <p className="text-lg font-medium tracking-[-0.02em] text-ink">{mark.name}</p>
                  <p className="mt-1 flex items-center gap-2 text-base leading-6 text-grey">
                    <span>{mark.role}</span>
                    {mark.labelled ? (
                      <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[11px] font-medium uppercase tracking-[0.05em]">
                        Labelled
                      </span>
                    ) : null}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>
      <footer className="border-t border-line bg-snow">
        <div className="mx-auto flex max-w-page flex-col gap-4 px-5 py-8 text-base leading-6 text-grey md:flex-row md:flex-wrap md:items-center md:justify-between md:px-10">
          <p>Built for Merry Shipmas</p>
          <nav className="flex flex-wrap items-center gap-x-8 gap-y-3" aria-label="Footer">
            <a
              href="https://github.com/Riyu-D1/santa-protocol-app"
              className="landing-link inline-flex min-h-11 items-center underline decoration-line underline-offset-4"
            >
              GitHub
            </a>
            <Link
              href="/live"
              className="landing-link inline-flex min-h-11 items-center underline decoration-line underline-offset-4"
            >
              Live board
            </Link>
            <Link
              href="/privacy"
              className="landing-link inline-flex min-h-11 items-center underline decoration-line underline-offset-4"
            >
              Privacy
            </Link>
            <Link
              href="/terms"
              className="landing-link inline-flex min-h-11 items-center underline decoration-line underline-offset-4"
            >
              Terms
            </Link>
          </nav>
        </div>
      </footer>
    </>
  );
}

function StepIcon({ numeral }: { numeral: (typeof steps)[number]["numeral"] }) {
  const common = {
    width: 24,
    height: 24,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    "aria-hidden": true as const
  };

  if (numeral === "01") {
    return (
      <svg {...common}>
        <path d="M5 6.5h14v9H8.5L5 18.5V6.5Z" strokeLinejoin="round" />
      </svg>
    );
  }

  if (numeral === "02") {
    return (
      <svg {...common}>
        <path d="M8 7.5h10M8 12h10M8 16.5h6" strokeLinecap="round" />
        <circle cx="5" cy="7.5" r="0.8" fill="currentColor" stroke="none" />
        <circle cx="5" cy="12" r="0.8" fill="currentColor" stroke="none" />
        <circle cx="5" cy="16.5" r="0.8" fill="currentColor" stroke="none" />
      </svg>
    );
  }

  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="7.5" />
      <path d="M8.5 12.2 11 14.5 15.5 9.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
