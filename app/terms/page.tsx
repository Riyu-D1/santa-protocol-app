import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Terms of use",
  description: "The rules for using Santa Protocol: what it does, what it does not do, and fair use."
};

export default function TermsPage() {
  const contact = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "[OPERATOR_CONTACT_EMAIL]";
  return (
    <LegalPage title="Terms of use" updated="December 2026">
      {/* Draft, needs legal review before public launch. */}
      <LegalSection heading="The service">
        <p>
          Santa Protocol organises Secret Santa games over text messages. One person hosts, friends join with a code,
          names are drawn privately, and the app sends reminders until the exchange date. There is no app to install and
          no account.
        </p>
      </LegalSection>

      <LegalSection heading="What it costs">
        <p>
          The service itself is free. Your mobile carrier may charge for the texts you send and receive under your plan —
          message and data rates may apply. Santa Protocol never takes a cut of gifts and never handles money between
          players.
        </p>
      </LegalSection>

      <LegalSection heading="Fair use">
        <ul className="list-disc space-y-2 pl-5">
          <li>Only join games you were invited to, and only text the line from your own number.</li>
          <li>Do not use the relay to harass, spam, or abuse other players. Abusive content can be filtered and games can be cancelled.</li>
          <li>Do not try to defeat the privacy of the draw — the whole point is that nobody knows the pairs.</li>
          <li>One person may host up to three active games at a time.</li>
        </ul>
      </LegalSection>

      <LegalSection heading="What we do not promise">
        <p>
          Text delivery depends on carriers and providers outside our control, so messages can be delayed or lost. Gift
          ideas are suggestions only; what you buy is your choice. We are not responsible for the gifts themselves, for
          players who drop out after the draw, or for what players say to each other — though you can always leave or opt
          out.
        </p>
      </LegalSection>

      <LegalSection heading="Opting out">
        <p>
          You can stop everything at any time: reply <span className="font-mono">STOP</span> to any message. Reply{" "}
          <span className="font-mono">DELETE ME</span> to erase your details. See the{" "}
          <a href="/privacy" className="landing-link underline decoration-line underline-offset-4">
            privacy notice
          </a>{" "}
          for what is stored and for how long.
        </p>
      </LegalSection>

      <LegalSection heading="Changes and contact">
        <p>
          These terms may be updated; the date at the top shows the latest version. Questions go to{" "}
          <span className="font-mono text-sm">{contact}</span>.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
