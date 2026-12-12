export const steps = [
  {
    numeral: "01",
    title: "Text JOIN",
    body: "Send JOIN to the Santa line. That opens the round."
  },
  {
    numeral: "02",
    title: "Answer a few questions",
    body: "The Interviewer asks what you want. The answers stay in your private messages."
  },
  {
    numeral: "03",
    title: "Santa handles the rest",
    body: "The draw, the ideas and the reveal. The group never sees the pairs."
  }
] as const;

/**
 * Portrait hairlines stay on the token palette.
 * Santa keeps the red signal. Every other elf is ink.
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
    accent: "#1c140f"
  },
  {
    name: "Gift Scout",
    job: "Finds ideas that fit the budget.",
    image: "/agents/giftscout.jpg",
    accent: "#1c140f"
  },
  {
    name: "Matchmaker",
    job: "Draws the names. Nobody sees the pairs.",
    image: "/agents/matchmaker.jpg",
    accent: "#1c140f"
  },
  {
    name: "Treasurer",
    job: "Collects each share. One reminder at most.",
    image: "/agents/treasurer.jpg",
    accent: "#1c140f"
  }
] as const;
