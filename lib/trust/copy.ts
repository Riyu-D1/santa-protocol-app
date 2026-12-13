export const disclosureLine = "Santa Protocol game texts; msg frequency varies, msg&data rates may apply; reply STOP to opt out or HELP for help.";

export function contactEmail(): string {
  return process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || "the service operator";
}

/** Spec 2.7: programme name, msg&data rates, STOP instruction, contact email. */
export function helpText(): string {
  return `Santa Protocol: Secret Santa by text. Msg&data rates may apply. Reply STOP to opt out; questions to ${contactEmail()}.`;
}

export const deleteMeMustLeaveFirstText =
  "You're still in a game, so I can't erase you just yet. Text LEAVE first, then DELETE ME again.";

export const deleteMeFailedText = "Something went wrong erasing your data — please try DELETE ME again in a few minutes.";

export const stoppedText = "You've been opted out and won't get any more messages from Santa Protocol. Reply START any time to opt back in.";

export const restartText = "Welcome back! You're opted back in to Santa Protocol messages.";

export const deletedText = "Done. Your personal data has been erased from Santa Protocol and you won't be texted again. Thanks for playing.";

export const rateLimitedText = "Slow down a moment — you're messaging faster than we can keep up. Try again in a minute.";

/** Legacy signature kept for existing callers; the spec HELP text carries no URL. */
export function helpTextFor(appUrl?: string | null): string {
  void appUrl;
  return helpText();
}

/** Prepended to the very first direct message anyone receives from us. */
export function withFirstMessageDisclosure(text: string): string {
  return `${disclosureLine}\n\n${text}`;
}
