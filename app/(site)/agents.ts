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
 * Portrait hairlines echo each elf's hat. Page chrome stays on the token palette:
 * red is still only the signal and the primary button.
 */
export const elves = [
  {
    name: "Santa",
    job: "Reveals the pairs when the round is ready.",
    image: "/agents/santa-3d.webp",
    accent: "#c8102e"
  },
  {
    name: "Interviewer",
    job: "Asks what would make you smile, in private.",
    image: "/agents/interviewer-3d.webp",
    accent: "#1b7a45"
  },
  {
    name: "Gift Scout",
    job: "Finds ideas that fit the budget.",
    image: "/agents/giftscout-3d.webp",
    accent: "#14998f"
  },
  {
    name: "Matchmaker",
    job: "Draws the names. Nobody sees the pairs.",
    image: "/agents/matchmaker-3d.webp",
    accent: "#6a3d9a"
  },
  {
    name: "Treasurer",
    job: "Collects each share. One reminder at most.",
    image: "/agents/treasurer-3d.webp",
    accent: "#a6843c"
  }
] as const;
