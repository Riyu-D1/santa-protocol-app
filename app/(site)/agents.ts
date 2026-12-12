export const steps = [
  {
    numeral: "01",
    title: "Text JOIN",
    body: "One person texts JOIN to the Santa line and gets a game code. Everyone else joins by texting JOIN plus the code."
  },
  {
    numeral: "02",
    title: "Answer a few questions",
    body: "Everyone shares a wishlist in private. The host picks the budget and the date by text."
  },
  {
    numeral: "03",
    title: "Santa handles the rest",
    body: "Names are drawn privately, gift ideas fit the budget, reminders nudge kindly. The group never sees the pairs."
  }
] as const;

/**
 * Portrait hairlines echo each elf's hat. Page chrome stays on the token palette:
 * red is still only the signal and the primary button.
 */
export const elves = [
  {
    name: "Santa",
    job: "Reveals the pairs when the round is ready.",
    image: "/agents/santa.jpg",
    accent: "#c8102e"
  },
  {
    name: "Interviewer",
    job: "Asks what would make you smile, in private.",
    image: "/agents/interviewer.jpg",
    accent: "#1b7a45"
  },
  {
    name: "Gift Scout",
    job: "Finds ideas that fit the budget.",
    image: "/agents/giftscout.jpg",
    accent: "#14998f"
  },
  {
    name: "Matchmaker",
    job: "Draws the names. Nobody sees the pairs.",
    image: "/agents/matchmaker.jpg",
    accent: "#6a3d9a"
  },
  {
    name: "Treasurer",
    job: "Keeps track of who has bought. One reminder at most.",
    image: "/agents/treasurer.jpg",
    accent: "#a6843c"
  }
] as const;
