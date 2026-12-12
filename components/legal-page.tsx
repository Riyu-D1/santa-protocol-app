import Link from "next/link";
import type { ReactNode } from "react";

export function LegalH2({ children }: { children: ReactNode }) {
  return (
    <h2 className="mt-8 mb-2 text-lg font-semibold" style={{ color: "#8e0b20" }}>
      {children}
    </h2>
  );
}

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl px-5 py-12 text-ink" style={{ background: "var(--paper, #f4f2ef)", minHeight: "100dvh" }}>
      <Link href="/" className="text-sm underline" style={{ color: "#c8102e" }}>
        ← Santa Protocol
      </Link>
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">{title}</h1>
      <div className="mt-6 space-y-4 text-base leading-relaxed">{children}</div>
      <footer className="mt-12 border-t pt-6 text-sm text-neutral-600" style={{ borderColor: "#e4e1dd" }}>
        <nav className="flex gap-4">
          <Link href="/privacy" className="underline">Privacy</Link>
          <Link href="/terms" className="underline">Terms</Link>
          <Link href="/how-it-works" className="underline">How it works</Link>
        </nav>
      </footer>
    </main>
  );
}

