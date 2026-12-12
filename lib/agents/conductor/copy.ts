export const allowedEmoji = ["🎅", "🎁", "🤫", "✅", "🎄"] as const;

export const copy = {
  welcome:
    "Santa Protocol · Conductor\nHo ho ho, you're in. Next I'll ask you here what you'd like as a gift; text STOP any time to leave. 🎅",
  alreadyJoined:
    "Santa Protocol · Conductor\nHo ho ho, you're already in. Next I'll ask you here what you'd like as a gift; text STOP any time to leave. 🎅",
  joinUnknown: "I couldn't find that game. Text JOIN to start your own.",
  zeroSignupWelcome: (code: string) =>
    `Santa Protocol · Conductor\nHo ho, you host Secret Santa ${code}. Friends join by texting JOIN ${code} to this number, then the group chat opens; text STOP to leave.`,
  joinReminder: (code: string) =>
    `Ho ho, you're already in ${code}. Friends join by texting JOIN ${code} to this number, then the group chat opens; text STOP to leave.`,
  liveBoard: (url: string) => `Live board: ${url}\nText STOP to leave.`,
  stopped: "You're out. No more Santa Protocol messages. 🎄",
  groupOpening: "Santa Protocol · Conductor\nCrew assembled. Budget poll is next; text STOP to leave.",
  pollIntro: "Pick a budget cap. I'll close the poll at the deadline; text STOP to leave.",
  pollClosed: "Budget locked. Names are being drawn quietly. 🤫",
  namesDrawn: "The names are drawn. Check your DMs and don't tell a soul. 🤫",
  interviewsStarted: "Interviews are open in your DMs. Tell me what you like; text STOP to leave.",
  collecting: "Gift ideas are in. The pot card follows in your DM; text STOP to leave.",
  ready: "Everything is ready. Santa is on his way. 🎄",
  guardianBlock: "Nice try. I can't say who has whom.",
  santaTease: "Ho ho. The secrets are polished and ready. 🎅",
  santaGroupReveal: "Ho ho. The truth is out: every gift has found its maker. 🎅",
  shareHook: (url: string) => `Fancy running one for your own lot? Start yours here: ${url} 🎁`,
  santaRevealDm: (receiverName: string) => `Ho ho. Your person was ${receiverName} all along. 🎅`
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
