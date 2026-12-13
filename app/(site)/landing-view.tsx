import { LandingJoin } from "@/components/landing-join";
import { LandingPhoneMock } from "@/components/landing-phone-mock";
import Image from "next/image";
import Link from "next/link";
import { elves, steps } from "./agents";
import { formatCount } from "./counts";

export type LandingViewProps = {
  smsHref: string | null;
  qrDataUrl: string | null;
  maskedNumber: string | null;
  joinNumber: string | null;
  referralName: string | null;
  counts: { games: number; players: number; read: boolean };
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

const faqs = [
  {
    question: "Do I need an app or an account?",
    answer: "No. Everything happens in your ordinary text messages. If you can send a text, you can play."
  },
  {
    question: "Does everyone need the same kind of phone?",
    answer: "No. Santa Protocol works over SMS, RCS and iMessage, so mixed groups of iPhones and Androids are fine."
  },
  {
    question: "Who can see my wishlist and my answers?",
    answer: "Only you and the person who drew you. Answers are collected in your private messages and never posted to the group."
  },
  {
    question: "Who sees who drew whom?",
    answer: "During the game, nobody but the person buying. Matches are sent privately; finished-game pairs stay hidden unless the host explicitly chooses to show them."
  },
  {
    question: "What if I need to drop out?",
    answer: "Text LEAVE to leave the game. Before the draw the game simply carries on without you; after the draw the host may need to adjust plans."
  },
  {
    question: "How do I stop the messages?",
    answer: "Reply STOP to any message and we will not text you again. Reply START to opt back in, or DELETE ME to erase your details."
  }
] as const;

export function LandingView({ smsHref, qrDataUrl, maskedNumber, joinNumber, referralName, counts }: LandingViewProps) {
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
                Secret Santa run entirely by text message. Works on iPhone and Android — no app, no sign-up, no passwords.
              </p>
              <LandingJoin
                smsHref={smsHref}
                qrDataUrl={qrDataUrl}
                maskedNumber={maskedNumber}
                joinNumber={joinNumber}
                referralName={referralName}
              />
            </div>
            <LandingPhoneMock />
          </div>
        </section>

        <section className="bg-paper" aria-labelledby="elves-heading">
          <div className="mx-auto max-w-page px-5 py-16 md:px-10 md:py-24">
            <h2 id="elves-heading" className="text-2xl font-medium tracking-[-0.02em] text-ink md:text-3xl">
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
                    alt=""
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
            <h2 id="how-heading" className="text-2xl font-medium tracking-[-0.02em] text-ink md:text-3xl">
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
            Your wishlist stays private. Matches stay hidden while the game is running. The Guardian agent blocks leaks.
          </p>
        </section>

        <section className="bg-snow" aria-labelledby="faq-heading">
          <div className="mx-auto max-w-page px-5 py-16 md:px-10 md:py-24">
            <h2 id="faq-heading" className="text-2xl font-medium tracking-[-0.02em] text-ink md:text-3xl">
              Questions people actually ask
            </h2>
            <dl className="mt-10 grid gap-x-10 gap-y-8 md:grid-cols-2">
              {faqs.map((faq) => (
                <div key={faq.question} className="border-t border-line pt-4">
                  <dt className="text-lg font-medium tracking-[-0.02em] text-ink">{faq.question}</dt>
                  <dd className="mt-2 max-w-md text-base leading-6 text-grey">{faq.answer}</dd>
                </div>
              ))}
            </dl>
            {counts.read ? (
              <p data-testid="live-counts" className="mt-12 border-t border-line pt-4 text-base leading-6 text-grey">
                <span className="font-doto text-xl font-medium tabular-nums text-ink">{formatCount(counts.games)}</span>{" "}
                games run so far,{" "}
                <span className="font-doto text-xl font-medium tabular-nums text-ink">{formatCount(counts.players)}</span>{" "}
                players texted in.
              </p>
            ) : null}
          </div>
        </section>
      </main>
      <footer className="border-t border-line bg-snow">
        <div className="mx-auto flex max-w-page flex-col gap-4 px-5 py-8 text-base leading-6 text-grey md:flex-row md:flex-wrap md:items-center md:justify-between md:px-10">
          <p>Secret Santa, sorted over text message.</p>
          <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link href="/how-it-works" className="landing-link underline decoration-line underline-offset-4">
              How it works
            </Link>
            <Link href="/privacy" className="landing-link underline decoration-line underline-offset-4">
              Privacy
            </Link>
            <Link href="/terms" className="landing-link underline decoration-line underline-offset-4">
              Terms
            </Link>
            <Link href="/live" className="landing-link underline decoration-line underline-offset-4">
              Live board
            </Link>
            <a
              href="https://github.com/Riyu-D1/santa-protocol-app"
              className="landing-link underline decoration-line underline-offset-4"
            >
              GitHub
            </a>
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
