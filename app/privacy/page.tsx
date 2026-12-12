/* eslint-disable react/no-unescaped-entities -- long-form legal copy reads better with plain punctuation */
import type { Metadata } from "next";
import { LegalPage, LegalH2 } from "@/components/legal-page";

export const metadata: Metadata = { title: "Privacy policy" };

// DRAFT — needs legal review before public launch (see PROGRESS.md).

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy">
      <p>
        <em>Draft — pending legal review.</em> Last updated: December 2026.
      </p>
      <p>
        Santa Protocol runs Secret Santa games over text messages. This policy explains what we collect, why, and
        when we delete it. It is written to be understandable, and it applies whether you are in the UK, the EU or
        the US.
      </p>

      <LegalH2>What we collect</LegalH2>
      <ul className="list-disc pl-5 space-y-2">
        <li>Your phone number, because the whole service works by text. We only ever text people who texted us first.</li>
        <li>The messages you send us (join commands, wishlists, answers to gift questions).</li>
        <li>Your first name or nickname, if you give one, and your gift preferences.</li>
        <li>Technical logs needed to run and secure the service.</li>
      </ul>

      <LegalH2>How we protect your number</LegalH2>
      <p>
        Phone numbers are stored protected: we keep a keyed cryptographic hash of your number for lookups, encrypt
        numbers at rest, and only ever show the last 4 digits on screen or in logs. Our staff and systems never
        display full numbers in dashboards or log output.
      </p>

      <LegalH2>What we never do</LegalH2>
      <ul className="list-disc pl-5 space-y-2">
        <li>We never text anyone who has not texted us first. A host cannot add your number — you join yourself.</li>
        <li>We never sell or share your personal data with advertisers.</li>
        <li>We never reveal who has whom in a game before the organiser's reveal.</li>
      </ul>

      <LegalH2>Your choices, by text</LegalH2>
      <ul className="list-disc pl-5 space-y-2">
        <li><strong>STOP</strong> — we stop texting you, everywhere, immediately. Reply START to opt back in.</li>
        <li><strong>HELP</strong> — a short help message with the main commands.</li>
        <li><strong>DELETE ME</strong> — we erase your personal data: your number, name, wishlist and messages are
        scrubbed from every game. A one-way keyed hash remains on our opt-out suppression list so we can honour
        your choice never to be texted again.</li>
      </ul>

      <LegalH2>How long we keep data</LegalH2>
      <p>
        Personal data for a game is purged 60 days after the exchange date. Games that never set a date are purged
        90 days after creation. After purging, only anonymised counts (how many games ran, how many messages were
        sent) remain.
      </p>

      <LegalH2>Who processes data</LegalH2>
      <p>
        We use a small number of processors to run the service: our messaging provider (to deliver texts), our
        database host (to store game state) and our AI provider (to suggest gift ideas — messages are redacted
        before they are sent for processing). Each is bound by a data processing agreement.
      </p>

      <LegalH2>Your rights</LegalH2>
      <p>
        You can ask for a copy of your data, correct it, or have it deleted at any time. The fastest way is the
        DELETE ME text command; you can also write to us at the contact address on the join page. If you are in the
        UK or EU you also have the right to complain to your data protection authority. If you are in California or
        another US state with privacy laws, equivalent rights apply and we honour them the same way.
      </p>

      <LegalH2>Children</LegalH2>
      <p>Santa Protocol is for adults organising gift exchanges. It is not directed at children under 13.</p>
    </LegalPage>
  );
}
