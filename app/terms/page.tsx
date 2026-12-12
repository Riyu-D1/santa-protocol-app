/* eslint-disable react/no-unescaped-entities -- long-form legal copy reads better with plain punctuation */
import type { Metadata } from "next";
import { LegalPage, LegalH2 } from "@/components/legal-page";

export const metadata: Metadata = { title: "Terms of service" };

// DRAFT — needs legal review before public launch (see PROGRESS.md).

export default function TermsPage() {
  return (
    <LegalPage title="Terms of service">
      <p>
        <em>Draft — pending legal review.</em> Last updated: December 2026.
      </p>
      <p>
        These terms govern your use of Santa Protocol, a service that organises Secret Santa gift exchanges over
        text messages. By texting JOIN to our number you agree to them.
      </p>

      <LegalH2>The service</LegalH2>
      <p>
        Santa Protocol helps a group of people run a Secret Santa: it collects joiners by text, runs a budget poll,
        randomly assigns each person someone to buy for, helps with gift ideas and sends reminders. It is a
        coordination tool only.
      </p>

      <LegalH2>What we are not responsible for</LegalH2>
      <ul className="list-disc pl-5 space-y-2">
        <li>Gifts themselves. Buying, sending and quality of gifts is entirely between the players.</li>
        <li>Money. In the default mode no money ever moves through Santa Protocol: players buy their own gifts.
        If an organiser enables an optional payment collection feature, that is a separate agreement shown clearly
        at the time.</li>
        <li>What players say to each other. We moderate relayed group messages for abuse, but we are not the
        publisher of user content.</li>
      </ul>

      <LegalH2>Texting terms</LegalH2>
      <ul className="list-disc pl-5 space-y-2">
        <li>We only text numbers that text us first. Message frequency varies with game activity.</li>
        <li>Message and data rates from your carrier may apply.</li>
        <li>Reply STOP at any time to opt out of all messages. Reply START to opt back in. Reply HELP for help.</li>
        <li>Carriers are not liable for delayed or undelivered messages.</li>
      </ul>

      <LegalH2>Acceptable use</LegalH2>
      <p>
        Don't use Santa Protocol to harass anyone, send abuse, spam, or anything unlawful. We filter abusive
        content and rate-limit messaging, and we may remove players or cancel games that break these rules.
      </p>

      <LegalH2>Eligibility</LegalH2>
      <p>You must be old enough to organise a gift exchange in your country and at least 13 years old.</p>

      <LegalH2>Availability</LegalH2>
      <p>
        The service is provided "as is". We work hard to keep it reliable through December, but we don't guarantee
        uninterrupted service, and our liability is limited to the maximum extent the law allows.
      </p>

      <LegalH2>Changes</LegalH2>
      <p>If we change these terms we will update this page. Material changes will be flagged in the service.</p>
    </LegalPage>
  );
}
