import type { GameState } from "../../types";

export const allowedEmoji = ["🎅", "🎁", "🤫", "✅", "🎄"] as const;

export const copy = {
  welcome: (code: string) =>
    `Santa Protocol · Conductor\nYou're in Secret Santa ${code}. I'll guide you one step at a time here; text STOP any time to leave. 🎅`,
  joinNextSteps:
    "Nothing to reply yet. Vote once when the budget poll appears; the draw happens as soon as everyone has voted.",
  lateJoinNextSteps:
    "Voting is already open in the group. You may not see the poll itself, so just reply 10, 20 or 30 there; the draw happens as soon as everyone votes.",
  joinAddFailed: (code: string) =>
    `I couldn't add you to the group just now, sorry. Text JOIN ${code} again in a few minutes and I'll retry. 🎄`,
  alreadyJoined: (code: string) =>
    `Santa Protocol · Conductor\nYou're already in Secret Santa ${code}. I'll send the next step here when it's time; text STOP to leave.`,
  joinUnknown: "I couldn't find that game. Check the code and text JOIN CODE, or text JOIN to start your own.",
  zeroSignupWelcome: (code: string) =>
    `Santa Protocol · Conductor\nYou're hosting Secret Santa ${code}. Tell friends to text JOIN ${code} to this number; text STOP to leave. 🎅`,
  zeroSignupNextSteps:
    "You need three players including you. Once they join, I'll open the group chat and budget poll; the draw happens as soon as everyone votes.",
  joinReminder: (code: string) =>
    `You're already in ${code}; nothing to reply yet. Friends text JOIN ${code} here; the draw happens as soon as everyone votes.`,
  liveBoard: (url: string) => `Follow each step on the live board: ${url}\nText STOP to leave.`,
  stopped: "You're out, with my thanks. No more Santa Protocol messages. 🎄",
  groupOpening:
    "Santa Protocol · Conductor\nWelcome to your Secret Santa group. Step 1: vote once in the budget poll I'm about to send.",
  pollIntro:
    "Vote once now: tap the poll, or reply 10, 20 or 30 here. Voting closes 10 minutes after it opens; the draw happens as soon as everyone votes.",
  pollClosed: "Budget locked. Step 2: I'm drawing the Secret Santa names now, quietly. 🤫",
  namesDrawn:
    "The draw is done: everyone has one person, but the names stay secret for now. Next, answer the Interviewer's private questions. 🤫",
  interviewsStarted:
    "Step 3: the Interviewer is messaging you privately now. Answer there; short replies are fine and your answers stay secret.",
  collecting: "All wishlists are in. Step 4: Gift Scout is finding ideas; next you'll hear about the pot in your DM.",
  ready: "Everything is ready. Step 5: Santa will reveal the matches in this group right now. 🎄",
  guardianBlock: "Nice try. I can't say who has whom.",
  santaTease: "Final step: gifts and payments are ready. Santa is revealing the matches now. 🎅",
  santaGroupReveal: "Ho ho ho, the matches are out and the gift exchange is complete. Check your DM for your person. 🎅",
  shareHook: (url: string) => `Fancy running one for your own merry lot? Start yours here: ${url} 🎁`,
  santaRevealDm: (receiverName: string) => `Your person was ${receiverName} all along, and I'm so pleased. 🎅`,
  help: "I'm the Conductor: I run your Secret Santa one step at a time. Text STATUS for where we're at or STOP to leave; casual replies are fine. 🎅",
  helpUnknown:
    "Santa Protocol runs Secret Santa over text. Text JOIN to start a game, or JOIN followed by a game's code to join one.",
  tooFewPlayers:
    "Too few players are left to draw names fairly, so this game has to close. Text JOIN to start a fresh one any time. 🎄",
  voteAck: (optionText: string) => `Vote noted: ${optionText} it is. You can change it until voting closes. ✅`,
  receiverLeft: "Bad news: the person you drew has left the game, so you're off the hook for their gift. 🎄",
  inviteLink: (url: string) => `Share this invite page with friends — its QR pre-fills the join text: ${url}`,
  pollExpiredJoin: "Voting has closed for that game, so joining is closed. Text JOIN to start your own."
} as const;

export function statusCopy(state: GameState): string {
  if (state === "INTERVIEWING") {
    return "We're at the wishlist stage: answer the Interviewer's questions in your private DM. Short replies are fine and stay secret.";
  }
  return dmStageCopy(state) ?? "We're getting everything ready. Text HELP any time if you're unsure what to do.";
}

export function joinClosedCopy(state: GameState): string {
  if (state === "DRAFT") return "That game is not open yet. Text JOIN to start your own instead.";
  if (state === "REVEALED" || state === "CLOSED") {
    return "That gift exchange is complete, so joining is closed. Text JOIN to start your own.";
  }
  if (state === "POLLING") return "Voting has already started in that game, so joining is closed. Text JOIN to start your own.";
  if (state === "LOCKED") return "Voting has closed for that game, so joining is closed. Text JOIN to start your own.";
  return "The draw is done for that game, so joining is closed. Text JOIN to start your own.";
}

export function dmStageCopy(state: GameState): string | null {
  switch (state) {
    case "DRAFT":
    case "OPEN":
      return "We're at the joining stage. Nothing to reply yet; once three players are in, I'll open the budget poll.";
    case "POLLING":
      return "We're at the budget-vote stage: vote in the group poll or reply 10, 20 or 30 there. Voting closes 10 minutes after it opens.";
    case "LOCKED":
      return "We're at the draw stage. Names are being drawn quietly; the Interviewer will DM you next.";
    case "DRAWN":
      return "The draw just finished. The Interviewer will message you here shortly; nothing to reply yet.";
    case "INTERVIEWING":
      return null;
    case "COLLECTING":
      return "Wish interviews are done. We're at the gift-ideas and payment stage; Santa reveals once payments are complete.";
    case "READY":
      return "We're at the final stage. Santa is revealing the matches now.";
    case "REVEALED":
    case "CLOSED":
      return "The gift exchange is complete. Matches were sent privately; no reply is needed.";
  }
}

export const fixedCopyValues = [
  copy.welcome("ABCD"),
  copy.joinNextSteps,
  copy.lateJoinNextSteps,
  copy.joinAddFailed("ABCD"),
  copy.alreadyJoined("ABCD"),
  copy.joinUnknown,
  copy.zeroSignupWelcome("ABCD"),
  copy.zeroSignupNextSteps,
  copy.joinReminder("ABCD"),
  copy.liveBoard("https://example.com/live/ABCD"),
  copy.stopped,
  copy.groupOpening,
  copy.pollIntro,
  copy.pollClosed,
  copy.namesDrawn,
  copy.interviewsStarted,
  copy.collecting,
  copy.ready,
  copy.guardianBlock,
  copy.santaTease,
  copy.santaGroupReveal,
  copy.shareHook("https://example.com/?ref=0123456789abcdef0123456789abcdef"),
  copy.santaRevealDm("Alex"),
  copy.help,
  copy.helpUnknown,
  copy.tooFewPlayers,
  copy.voteAck("$20"),
  copy.receiverLeft,
  copy.inviteLink("https://example.com/j/ABCD"),
  copy.pollExpiredJoin,
  statusCopy("INTERVIEWING"),
  joinClosedCopy("DRAFT"),
  joinClosedCopy("LOCKED"),
  joinClosedCopy("REVEALED"),
  ...(["OPEN", "DRAFT", "POLLING", "LOCKED", "DRAWN", "COLLECTING", "READY", "REVEALED", "CLOSED"] as const).map((state) => dmStageCopy(state) ?? "")
] as const;
