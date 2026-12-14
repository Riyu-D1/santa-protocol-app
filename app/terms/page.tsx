import type { Metadata } from "next";
import { LegalSection, LegalShell } from "../(site)/legal-shell";

export const metadata: Metadata = {
  title: "Terms",
  alternates: { canonical: "/terms" },
  description: "The terms for using Santa Protocol, a hackathon Secret Santa service over text message."
};

export default function TermsPage() {
  return (
    <LegalShell title="Terms of use" updated="14 December 2026">
      <p className="text-ink">
        Santa Protocol is a hackathon project that runs Secret Santa games over text message. By texting the Santa
        line you agree to these terms. They are written for a demonstration service and have not been reviewed by a
        lawyer.
      </p>

      <LegalSection heading="The service">
        <p>
          The service is provided as-is, as a demo. It may be unavailable, changed or shut down at any time without
          notice. Games may fail to complete. Do not rely on it for anything important.
        </p>
      </LegalSection>

      <LegalSection heading="Your responsibilities">
        <ul className="list-disc space-y-2 pl-5">
          <li>Only join games with people you know, and only with your own phone number.</li>
          <li>Do not use the service to harass, spam or deceive anyone.</li>
          <li>Do not send unlawful, hateful or explicit content to the Santa line.</li>
          <li>If you agree to take part in a gift exchange, the gift itself is between you and the other players. The service only coordinates the draw.</li>
        </ul>
      </LegalSection>

      <LegalSection heading="Money">
        <p>
          Any payment or collection features are demonstrations. Never send money, card details or payment links
          through the Santa line expecting a real transaction guarantee. The service is not a payment provider.
        </p>
      </LegalSection>

      <LegalSection heading="AI agents">
        <p>
          The elves are AI agents. They can make mistakes, misunderstand messages or produce odd replies. Treat their
          output as entertainment-quality coordination, not advice.
        </p>
      </LegalSection>

      <LegalSection heading="Liability">
        <p>
          To the maximum extent permitted by law, the project authors accept no liability for anything arising from
          use of the service, including failed draws, undelivered messages or gifts that never arrive.
        </p>
      </LegalSection>

      <LegalSection heading="Contact">
        <p>
          The project lives at{" "}
          <a
            href="https://github.com/Riyu-D1/santa-protocol-app"
            className="landing-link text-ink underline decoration-line underline-offset-4"
          >
            github.com/Riyu-D1/santa-protocol-app
          </a>
          .
        </p>
      </LegalSection>
    </LegalShell>
  );
}
