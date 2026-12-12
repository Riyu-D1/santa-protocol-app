import Link from "next/link";
import type { ReactNode } from "react";

export function LegalPage({
  title,
  updated,
  children
}: {
  title: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <main className="bg-snow">
      <div className="mx-auto max-w-3xl px-5 py-12 md:px-8 md:py-16">
        <Link href="/" className="landing-link font-doto text-lg font-semibold uppercase tracking-normal">
          Santa Protocol
        </Link>
        <h1 className="mt-8 text-3xl font-medium tracking-[-0.02em] text-ink md:text-4xl">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-grey">Last updated {updated}. Plain-English draft, pending legal review.</p>
        <div className="legal-prose mt-8">{children}</div>
        <footer className="mt-12 border-t border-line pt-6 text-sm leading-6 text-grey">
          <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link href="/" className="landing-link underline decoration-line underline-offset-4">
              Home
            </Link>
            <Link href="/how-it-works" className="landing-link underline decoration-line underline-offset-4">
              How it works
            </Link>
            <Link href="/privacy" className="landing-link underline decoration-line underline-offset-4">
              Privacy
            </Link>
            <Link href="/terms" className="landing-link underline decoration-line underline-offset-4">
              Terms
            </Link>
          </nav>
        </footer>
      </div>
    </main>
  );
}

export function LegalSection({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-xl font-medium tracking-[-0.02em] text-ink">{heading}</h2>
      <div className="mt-3 space-y-3 text-base leading-7 text-ink">{children}</div>
    </section>
  );
}
