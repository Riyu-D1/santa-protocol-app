/* eslint-disable react/no-unescaped-entities -- long-form legal copy reads better with plain punctuation */
import type { Metadata } from "next";
import { LegalPage, LegalH2 } from "@/components/legal-page";

export const metadata: Metadata = { title: "How it works" };

export default function HowItWorksPage() {
  return (
    <LegalPage title="How it works">
      <p>Secret Santa, run entirely over text messages. No app to download, no accounts, no passwords.</p>

      <LegalH2>1. Start a game</LegalH2>
      <p>
        Text <strong>JOIN</strong> to the Santa number. You'll get back a four-letter game code and a link you can
        share with friends.
      </p>

      <LegalH2>2. Friends join themselves</LegalH2>
      <p>
        Everyone else texts <strong>JOIN</strong> followed by your code — for example <strong>JOIN ABCD</strong> —
        or taps the shared link, which pre-fills the text. Nobody is ever added by someone else: each person joins
        with their own phone, which is how we know everyone consented.
      </p>

      <LegalH2>3. Pick a budget together</LegalH2>
      <p>
        Once three or more people have joined, Santa Protocol opens a group chat and runs a quick budget poll.
        When everyone's voted, the budget is locked.
      </p>

      <LegalH2>4. Names are drawn in secret</LegalH2>
      <p>
        Each player gets a private text with the name of the person they're buying for. Nobody — not even the
        organiser — can see the full list of pairings before the reveal. Couples and other exclusions can be
        respected so nobody draws their partner.
      </p>

      <LegalH2>5. Gift ideas and gentle reminders</LegalH2>
      <p>
        Answer a few questions in your private chat and you'll get gift ideas inside the budget. As the exchange
        date approaches, Santa Protocol sends friendly reminders and tracks who has marked their gift as bought.
      </p>

      <LegalH2>Your privacy, in one paragraph</LegalH2>
      <p>
        Phone numbers are stored hashed and encrypted; only the last four digits are ever shown. Reply{" "}
        <strong>STOP</strong> at any time to opt out of all messages, <strong>HELP</strong> for help, and{" "}
        <strong>DELETE ME</strong> to have your personal data erased. Everything is purged automatically 60 days
        after the exchange. Full details are in the privacy policy linked below.
      </p>
    </LegalPage>
  );
}
