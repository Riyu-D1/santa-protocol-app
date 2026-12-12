export const disclosureLine = "Santa Protocol: festive group organising by text. Msg frequency varies. Reply STOP to opt out, HELP for help.";

export const helpText =
  "Santa Protocol help: text JOIN plus the 4-letter code to join a friend's game, or JOIN alone to host your own. Commands: STOP to opt out, START to opt back in, DELETE ME to erase your data. Privacy and terms are linked from the Santa Protocol join page.";

export const stoppedText = "You've been opted out and won't get any more messages from Santa Protocol. Reply START any time to opt back in.";

export const restartText = "Welcome back! You're opted back in to Santa Protocol messages.";

export const deletedText = "Done. Your personal data has been erased from Santa Protocol and you won't be texted again. Thanks for playing.";

export const rateLimitedText = "Slow down a moment — you're messaging faster than we can keep up. Try again in a minute.";

export function helpTextFor(appUrl: string | null | undefined): string {
  return helpText.replace("{appUrl}", appUrl && appUrl.length > 0 ? appUrl.replace(/\/$/, "") : "the Santa Protocol site");
}

/** Prepended to the very first direct message anyone receives from us. */
export function withFirstMessageDisclosure(text: string): string {
  return `${disclosureLine}\n\n${text}`;
}
