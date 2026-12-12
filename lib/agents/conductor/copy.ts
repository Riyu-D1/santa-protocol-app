export const allowedEmoji = ["🎅", "🎁", "🤫", "✅", "🎄"] as const;

export const copy = {
  welcome:
    "Santa Protocol · Conductor\nRight, you're in, and what a jolly start. Next I'll ask you here what you'd like as a gift; text STOP any time to leave.",
  alreadyJoined:
    "Santa Protocol · Conductor\nYou're already in, and I'm glad of the company. Next I'll ask you here what you'd like as a gift; text STOP any time to leave.",
  joinUnknown: "I couldn't find that game, I'm afraid. Text JOIN to start your own.",
  zeroSignupWelcome: (code: string) =>
    `Santa Protocol · Conductor\nA jolly Secret Santa: you host ${code}. Friends join by texting JOIN ${code} to this number, then the group chat opens; text STOP to leave.`,
  joinReminder: (code: string) =>
    `You're already in ${code}, and I'm glad of it. Friends join by texting JOIN ${code} to this number, then the group chat opens; text STOP to leave.`,
  liveBoard: (url: string) => `The live board awaits: ${url}\nText STOP to leave.`,
  stopped: "You're out, with my thanks. No more Santa Protocol messages. 🎄",
  groupOpening: "Santa Protocol · Conductor\nThe crew is assembled, and I'm delighted. Budget poll is next; text STOP to leave.",
  pollIntro: "Pick a budget cap, my friends. I'll close the poll at the deadline; text STOP to leave.",
  pollClosed: "The budget is locked, and a fine one it is. Names are being drawn quietly. 🤫",
  namesDrawn: "The names are drawn, my dears. Check your DMs and don't tell a soul. 🤫",
  interviewsStarted: "Interviews are open in your DMs, and I'm all ears. Tell me what you like; text STOP to leave.",
  collecting: "The gift ideas are in, splendid. The pot card follows in your DM; text STOP to leave.",
  ready: "Everything is ready, and the tree is up. Santa is on his way. 🎄",
  guardianBlock: "Nice try. I can't say who has whom.",
  santaTease: "The secrets are polished and ready, my friends. Hold tight. 🎅",
  santaGroupReveal: "Ho ho ho. The truth is out: every gift has found its maker. 🎅",
  shareHook: (url: string) => `Fancy running one for your own merry lot? Start yours here: ${url} 🎁`,
  santaRevealDm: (receiverName: string) => `Your person was ${receiverName} all along, and I'm so pleased. 🎅`
} as const;

export const fixedCopyValues = [
  copy.welcome,
  copy.alreadyJoined,
  copy.joinUnknown,
  copy.zeroSignupWelcome("ABCD"),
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
  copy.santaRevealDm("Alex")
] as const;
