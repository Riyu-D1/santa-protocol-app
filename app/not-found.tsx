import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-5 py-16 text-ink">
      <section className="w-full max-w-md rounded-[28px] border border-line bg-snow p-8 text-center shadow-[0_24px_70px_rgba(17,17,17,0.07)]">
        <p className="font-doto text-sm font-semibold uppercase tracking-[0.04em] text-red-signal">Santa Protocol</p>
        <h1 className="mt-4 font-doto text-4xl font-semibold tracking-[-0.03em]">This page is off the sleigh route</h1>
        <p className="mt-4 text-base leading-7 text-grey">
          The link may be old, mistyped, or the game may already be complete. Head home or watch the labelled demo
          workshop instead.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link
            href="/"
            className="landing-cta inline-flex min-h-11 items-center justify-center rounded-full bg-red-signal px-5 font-medium text-snow"
          >
            Go home
          </Link>
          <Link
            href="/live/MOCK"
            className="landing-link inline-flex min-h-11 items-center justify-center rounded-full border border-line px-5 font-medium text-ink"
          >
            Demo workshop
          </Link>
        </div>
      </section>
    </main>
  );
}
