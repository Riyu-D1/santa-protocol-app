import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Privacy notice",
  description: "What Santa Protocol stores, who sees what, how long it is kept, and how to delete your data."
};

export default function PrivacyPage() {
  const contact = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "[OPERATOR_CONTACT_EMAIL]";
  return (
    <LegalPage title="Privacy notice" updated="December 2026">
      {/* Draft, needs legal review before public launch. */}
      <LegalSection heading="What this is">
        <p>
          Santa Protocol runs Secret Santa games over ordinary text messages. There is no app and no account: everything
          happens in SMS, RCS or iMessage. This notice explains what we store, who sees it, and how to get it deleted.
        </p>
      </LegalSection>

      <LegalSection heading="What we store">
        <ul className="list-disc space-y-2 pl-5">
          <li>Your phone number, because the game is run by text. Numbers are stored normalised and never shown in full anywhere.</li>
          <li>The name you give when asked, shown to other players as a first name.</li>
          <li>Your wishlist text and the messages you send us, so the game can relay them to the right person.</li>
          <li>Game metadata: who is in which game, the budget, the exchange date, and technical delivery records.</li>
        </ul>
        <p>We never ask for your address, payment card, email password, or anything beyond the above.</p>
      </LegalSection>

      <LegalSection heading="Who sees what">
        <ul className="list-disc space-y-2 pl-5">
          <li>The person who drew you (your Secret Santa) sees your first name and your wishlist.</li>
          <li>The host sees first names of players — never wishlist contents or pairs while the game is running.</li>
          <li>The full list of who drew whom is hidden while the game is running. After the game is finished it stays hidden unless the host explicitly chooses SHOW PAIRS.</li>
          <li>The live board shows first names and progress counts only, and only to people the host shared the private link with.</li>
        </ul>
      </LegalSection>

      <LegalSection heading="Who processes the data">
        <p>
          Your messages travel through the messaging provider the operator has configured (a business texting provider).
          If the operator enables the optional AI features, message text may be processed by the configured AI provider to
          understand free-text replies, describe wishlist photos, transcribe voice notes and suggest gifts. No data is sent anywhere else: no analytics, no advertising, no
          tracking pixels, no sale of data.
        </p>
      </LegalSection>

      <LegalSection heading="How long it is kept">
        <p>
          Thirty days after a game finishes or is cancelled, wishlists, messages and match records are deleted, and player
          numbers and names are erased, keeping only anonymous counts. Technical delivery records are deleted after thirty
          days regardless. If you opt out with STOP, a one-way hash of your number is kept so we can honour the opt-out —
          it cannot be reversed back into your number.
        </p>
      </LegalSection>

      <LegalSection heading="Your choices">
        <ul className="list-disc space-y-2 pl-5">
          <li>Text <span className="font-mono">STOP</span> at any time to opt out of all messages, across every game.</li>
          <li>Text <span className="font-mono">START</span> to opt back in.</li>
          <li>Text <span className="font-mono">LEAVE</span> to leave one game but stay reachable for others.</li>
          <li>
            Leave active games first, then text <span className="font-mono">DELETE ME</span> to erase your number, name, wishlist and messages. We confirm
            once and never text you again.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="Lawful basis and your rights">
        <p>
          We only text numbers that texted us first, and process the minimum needed to run the game you joined — the
          lawful basis is performing the service you asked for. Depending on where you live (including the UK and EEA),
          you may have rights of access, correction, deletion, portability and objection. The DELETE ME command handles
          deletion directly; for anything else contact the operator below.
        </p>
      </LegalSection>

      <LegalSection heading="Contact">
        <p>
          The operator of this deployment can be reached at{" "}
          <span className="font-mono text-sm">{contact}</span>. Each deployment is run independently; this notice covers
          the Santa Protocol software as deployed by that operator.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
