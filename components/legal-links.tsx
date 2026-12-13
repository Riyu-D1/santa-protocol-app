import Link from "next/link";

export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <footer className={className} aria-label="Legal">
      <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs leading-5 text-grey" aria-label="Footer">
        <Link href="/privacy" className="landing-link underline decoration-line underline-offset-4">
          Privacy
        </Link>
        <Link href="/terms" className="landing-link underline decoration-line underline-offset-4">
          Terms
        </Link>
      </nav>
    </footer>
  );
}
