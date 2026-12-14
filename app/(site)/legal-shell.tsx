import Link from "next/link";
import type { ReactNode } from "react";

export function LegalShell({
  title,
  updated,
  children
}: {
  title: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <main className="min-h-dvh bg-paper text-ink">
      <div className="mx-auto max-w-2xl px-5 py-10 md:py-16">
        <Link
          href="/"
          className="landing-link inline-flex min-h-11 items-center text-base font-medium text-ink underline decoration-line underline-offset-4"
        >
          Santa Protocol
        </Link>
        <h1 className="mt-8 font-doto text-4xl font-semibold tracking-[-0.03em] md:text-5xl">{title}</h1>
        <p className="mt-2 text-sm text-grey">Last updated {updated}</p>
        <div className="mt-8 space-y-8 text-base leading-7 text-ink">{children}</div>
        <footer className="mt-16 border-t border-line pt-6 text-sm text-grey">
          <p>
            Santa Protocol is a hackathon project.{" "}
            <Link href="/privacy" className="landing-link underline decoration-line underline-offset-4">
              Privacy
            </Link>{" "}
            ·{" "}
            <Link href="/terms" className="landing-link underline decoration-line underline-offset-4">
              Terms
            </Link>
          </p>
        </footer>
      </div>
    </main>
  );
}

export function LegalSection({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section aria-labelledby={heading.toLowerCase().replace(/[^a-z0-9]+/g, "-")}>
      <h2
        id={heading.toLowerCase().replace(/[^a-z0-9]+/g, "-")}
        className="font-doto text-xl font-semibold tracking-[-0.02em]"
      >
        {heading}
      </h2>
      <div className="mt-2 space-y-3 text-grey">{children}</div>
    </section>
  );
}
