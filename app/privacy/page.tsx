import type { Metadata } from "next";
import { LegalSection, LegalShell } from "../(site)/legal-shell";

export const metadata: Metadata = {
  title: "Privacy",
  alternates: { canonical: "/privacy" },
  description: "How Santa Protocol handles your phone number, messages and wishlist answers."
};

export default function PrivacyPage() {
  return (
    <LegalShell title="Privacy" updated="14 December 2026">
      <p className="text-ink">
        Santa Protocol is a hackathon project: Secret Santa run by AI agents over text message. This page explains, in
        plain language, what data the game uses and why. It has not been reviewed by a lawyer.
      </p>

      <LegalSection heading="What we collect">
        <p>To run a game we need:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>Your phone number, because the whole game happens over text message.</li>
          <li>The messages you send to the Santa line, such as JOIN, poll votes and your answers to the Interviewer.</li>
          <li>Your wishlist answers: likes, dislikes, sizes and anything you tell the Interviewer in private.</li>
        </ul>
        <p>We do not run analytics or tracking on the website, and we do not use advertising cookies.</p>
      </LegalSection>

      <LegalSection heading="Who can see what">
        <ul className="list-disc space-y-2 pl-5">
          <li>Your wishlist answers stay in your private chat with Santa. The group never sees them.</li>
          <li>Nobody sees who drew whom, including the host. Only your own assignment is texted to you privately.</li>
          <li>The public live board shows the game in progress with masked phone numbers and no pairings.</li>
        </ul>
      </LegalSection>

      <LegalSection heading="Who processes the data">
        <p>
          Text messages are delivered through Linq, and the elf agents are powered by AI models (Nebius/OpenAI). Your
          messages pass through those services so the agents can read and reply to them. Game data is stored in a
          Supabase database.
        </p>
      </LegalSection>

      <LegalSection heading="How long we keep it">
        <p>
          This is a demonstration project, not a permanent service. Game data may be deleted at any time after a game
          finishes, and the whole project may be wound down after the hackathon. Do not treat it as long-term storage.
        </p>
      </LegalSection>

      <LegalSection heading="Your controls">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Text <span className="font-mono text-ink">STOP</span> at any time to stop receiving messages.
          </li>
          <li>
            Text <span className="font-mono text-ink">LEAVE</span> to leave a game before the draw.
          </li>
          <li>Never send sensitive personal information, passwords or payment details by text to the Santa line.</li>
        </ul>
      </LegalSection>

      <LegalSection heading="Contact">
        <p>
          Questions or deletion requests can be raised through the project repository at{" "}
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
