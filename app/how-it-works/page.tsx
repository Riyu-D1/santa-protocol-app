import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "How it works",
  description: "Secret Santa over text messages in three steps: host texts JOIN, friends join with the code, names are drawn privately."
};

export default function HowItWorksPage() {
  return (
    <LegalPage title="How it works" updated="December 2026">
      <LegalSection heading="1 · Someone hosts">
        <p>
          One person texts <span className="font-mono">JOIN</span> to the Santa line. They become the host and get back a
          short game code. There is nothing to install and no account — the host manages everything by text.
        </p>
      </LegalSection>

      <LegalSection heading="2 · Everyone joins">
        <p>
          The host shares the code (or the QR code and link from the home page). Friends text{" "}
          <span className="font-mono">JOIN</span> plus the code, answer with their first name, and add a wishlist by
          texting <span className="font-mono">WISH</span> followed by whatever they like. The host sets a budget with{" "}
          <span className="font-mono">BUDGET 20</span> and the exchange date with <span className="font-mono">DATE</span>.
        </p>
      </LegalSection>

      <LegalSection heading="3 · Names are drawn, privately">
        <p>
          When everyone is in, the host texts <span className="font-mono">DRAW</span>. Each player gets one private
          message saying who they are buying for, the budget, and that person&apos;s wishlist. Nobody — not even the host —
          ever sees the full list of pairs. Wishlist updates after the draw are forwarded quietly to exactly the right
          person.
        </p>
      </LegalSection>

      <LegalSection heading="Useful things to text">
        <ul className="list-disc space-y-2 pl-5">
          <li><span className="font-mono">STATUS</span> — how your game is going.</li>
          <li><span className="font-mono">WISHLIST</span> or <span className="font-mono">WISH</span> — add to your own list.</li>
          <li><span className="font-mono">BOUGHT</span> — mark your gift as bought ✅.</li>
          <li><span className="font-mono">LEAVE</span> — drop out before the draw.</li>
          <li><span className="font-mono">HELP</span> — what you can do right now.</li>
          <li><span className="font-mono">STOP</span> — opt out of all messages, always honoured.</li>
        </ul>
        <p className="mt-4">
          <Link href="/" className="landing-link underline decoration-line underline-offset-4">
            Back to the home page to start a game
          </Link>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
