import { disclosureLine } from "../trust/copy";

const HELP_OR_LEAVE = "Text HELP for help or LEAVE to leave.";

function money(amountMinor: number, currency: string): string {
  const amount = (amountMinor / 100).toFixed(amountMinor % 100 === 0 ? 0 : 2);
  const symbols: Record<string, string> = { GBP: "£", USD: "$", EUR: "€", AUD: "A$", NZD: "NZ$", INR: "₹", ZAR: "R", SGD: "S$" };
  const code = currency.toUpperCase();
  return `${symbols[code] ?? `${code} `}${amount}`;
}

export const copy = {
  help: `I can help you join, name players, collect wishes and run the draw. ${HELP_OR_LEAVE}`,
  hostHelp: `You can set BUDGET, DATE, EXCLUDE two names, REMIND, DRAW, CANCEL or CLOSE. ${HELP_OR_LEAVE}`,
  unknownNoGame: `${disclosureLine}\n\nText JOIN to start a Secret Santa or JOIN <CODE> to join one; reply HELP for help or STOP to opt out.`,
  gameNotFound: `I couldn't find that game. Check the code and text JOIN followed by the code.`,
  alreadyHosting: (code: string) => `You already have a game on the go: ${code}. Text HELP for host commands or LEAVE to leave it.`,
  hostUnnamed: (code: string) => `Your game is ${code}. What should we call you?`,
  tooManyGames: `You already have three active games, so I cannot start another just now. Finish or cancel one first.`,
  hostWelcome: `Welcome to Santa Protocol 🎅 What should we call you? ${disclosureLine}`,
  hostShare: (code: string, numberCopy: string, inviteLink: string | null) => {
    const invite = inviteLink ? `, or send them ${inviteLink}` : "";
    return `Share this: text JOIN ${code} to ${numberCopy}${invite}. Keep your live board link private when it arrives; text HELP for help or LEAVE to leave.`;
  },
  viewerLink: (url: string) => `Your private live board: ${url}. Keep it secret and text HELP for help or LEAVE to leave.`,
  guestWelcome: `You are in 🎁 What should we call you? ${disclosureLine}`,
  alreadyInGame: `You are already in this game. Text STATUS for the latest or LEAVE to leave.`,
  joinClosed: `That game has already drawn names, so nobody new can join. Text HELP for help or LEAVE to leave.`,
  joinFinished: `That game is finished. Text JOIN to start a new one.`,
  gameFull: `That game is full. Ask the host to start another one if needed.`,
  rejoined: (name: string | null) => name ? `Welcome back, ${name}. Text STATUS for the latest or HELP for help.` : `Welcome back. What should we call you?`,
  nameSet: (name: string) => `Lovely, ${name}. Text WISH with ideas; the host draws names when everyone is ready.`,
  nameNeeded: `What should we call you?`,
  wishAdded: `Added to your wishlist. Text WISHES to see it or CLEAR WISHES to start again.`,
  wishesEmpty: `Your wishlist is empty. Text WISH followed by something you would like.`,
  wishesList: (items: readonly string[]) => `Your wishlist: ${items.join("; ")}. Text CLEAR WISHES to start again, HELP for help or LEAVE to leave.`,
  wishesCleared: `Your wishlist is clear. Text WISH followed by something new.`,
  playersList: (count: number, names: readonly string[]) => `${count} player${count === 1 ? "" : "s"}: ${names.join(", ")}. ${HELP_OR_LEAVE}`,
  statusOpen: (missing: readonly string[]) => `The game is open; ${missing.length ? `still needed: ${missing.join(", ")}` : "it is ready for the host to draw"}. ${HELP_OR_LEAVE}`,
  statusDrawn: `The names are drawn; check your direct messages 🤫. Text HELP for help or LEAVE to leave.`,
  statusFinished: `This game is finished. Text JOIN to start a new one.`,
  statusCancelled: `This game was cancelled. Text JOIN to start a new one.`,
  leftGame: `You have left this game. Text JOIN followed by the code to rejoin while it is open.`,
  hostOnly: `Only the host can do that. Text HELP for the commands you can use.`,
  budgetSet: (amountMinor: number, currency: string) => `Budget set to ${money(amountMinor, currency)}. Text HELP for host commands.`,
  budgetBad: `I could not read that budget. Try BUDGET 20 or BUDGET £25.`,
  dateSet: (date: string) => `Exchange date set to ${date}. Text HELP for host commands.`,
  dateBad: `I could not read that date. Try DATE 24 December or DATE 24/12.`,
  exclusionSet: (first: string, second: string) => `${first} and ${second} will not draw each other. Text HELP for host commands.`,
  exclusionRemoved: (first: string, second: string) => `${first} and ${second} can draw each other again. Text HELP for host commands.`,
  namesAmbiguous: `I could not match those names exactly. Use the names shown by PLAYERS.`,
  exclusionMissing: `I need two player names, for example EXCLUDE Alex Sam.`,
  includeMissing: `I need two player names, for example INCLUDE Alex Sam.`,
  kicked: (name: string) => `${name} has been removed. ${HELP_OR_LEAVE}`,
  kickMissing: `I could not find that player. Use the name shown by PLAYERS.`,
  cannotKickAfterDraw: `Players cannot be removed after the draw. You can CANCEL the game instead.`,
  reminded: `I have nudged the players who still need to add a name or wishlist. ${HELP_OR_LEAVE}`,
  remindTooSoon: `I have already nudged them recently. Try again after twelve hours.`,
  drawNotEnough: `You need at least three named players before the draw. Text PLAYERS to check who is in.`,
  drawUnnamed: `Everyone needs a name before the draw. Text REMIND to nudge them.`,
  drawImpossible: `Those exclusions make a valid draw impossible. Include at least one pair and try again.`,
  drawAlready: `The names are already drawn. Check your direct messages 🤫`,
  drawnBroadcast: `The names are drawn, check your DMs 🤫`,
  assignment: (receiver: string, budget: string | null, wishes: string | null, date: string | null) => {
    const details = [
      budget ? `budget ${budget}` : null,
      date ? `exchange date ${date}` : null,
      wishes ? `their wishlist: ${wishes}` : "no wishlist yet; I will forward it when it arrives"
    ].filter(Boolean).join("; ");
    const detailText = details ? details.charAt(0).toUpperCase() + details.slice(1) : "";
    return `You're buying for ${receiver}. ${detailText}; text HELP for help or LEAVE to leave.`;
  },
  reopened: `The draw has been reopened before anyone was told. You can change details and DRAW again.`,
  reopenTooLate: `The draw cannot be reopened because the results have already been sent.`,
  cancelAsk: `Text YES within ten minutes to cancel this game. Otherwise nothing changes.`,
  cancelExpired: `That cancellation expired. Text CANCEL again if you still mean it.`,
  cancelledBroadcast: `The host has cancelled this Secret Santa. Text JOIN to start a new one.`,
  gameRenamed: (name: string) => `Game renamed to ${name}. Text HELP for host commands.`,
  closeBeforeDraw: `Names have not been drawn yet. Use CANCEL if you do not want to continue.`,
  closedBroadcast: `This Secret Santa is finished. Thank you for playing 🎄`,
  showPairsOnlyAfterFinish: `Pairs can only be shown after the game is finished. Text CLOSE after the exchange first.`,
  pairsShown: `Pairs are now visible on your private live board. Text SHOW PAIRS again to hide them.`,
  pairsHidden: `Pairs are hidden on your private live board. Text SHOW PAIRS again to reveal them.`,
  forwardedWish: (receiver: string, wish: string) => `${receiver} added to their wishlist: ${wish}. Text HELP for help or LEAVE to leave.`,
  forwardedWishClear: (receiver: string) => `${receiver} cleared their wishlist. Text HELP for help or LEAVE to leave.`,
  exclusionNotFound: `Those two players were not excluded. Text HELP for host commands.`,
  exclusionsAfterDraw: `Exclusions cannot be changed after the draw. Text HELP for host commands.`,
  budgetChanged: (amountMinor: number, currency: string) => `The host changed the budget to ${money(amountMinor, currency)}. Text HELP for help or LEAVE to leave.`,
  dateChanged: (date: string) => `The host changed the exchange date to ${date}. Text HELP for help or LEAVE to leave.`,
  whichGame: `Which game? Reply with the code.`,
  routeRemembered: (code: string) => `I will use game ${code} for your next reply. Text HELP for help or LEAVE to leave.`,
  hostNudge: (code: string) => `Your game ${code} still needs three players. Share the code when you are ready.`,
  nameNudge: `A quick nudge: what should we call you? Text HELP for help or LEAVE to leave.`,
  giftFallback: `I cannot think of ideas just now, but their wishlist is the safest guide. Text HELP for help or LEAVE to leave.`,
  mediaUnreadable: `I could not read that photo or voice note just now. Type your wish as text instead or text HELP for help.`
} as const;

export function formatMoney(amountMinor: number, currency: string): string {
  return money(amountMinor, currency);
}

export function helpCopy(host: boolean, contactEmail: string): string {
  const capability = host
    ? "You can set BUDGET, DATE, EXCLUDE two names, REMIND, DRAW, CANCEL or CLOSE"
    : "I can help you join, name players, collect wishes and run the draw";
  return `${capability}. Santa Protocol game messages; msg&data rates may apply, contact ${contactEmail}; reply STOP to opt out or LEAVE to leave.`;
}
