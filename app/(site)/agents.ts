export const steps = [
  {
    numeral: "01",
    title: "Text JOIN",
    body: "Send JOIN and the game code to the Santa line. That opens the round."
  },
  {
    numeral: "02",
    title: "Answer the poll",
    body: "A budget poll lands in the group. Vote once. It closes on the deadline."
  },
  {
    numeral: "03",
    title: "Get your person in a DM",
    body: "Your name arrives in a private message. The group never sees the pairs."
  }
] as const;

export const agents = [
  {
    name: "Conductor",
    body: "Opens the game, runs the poll, and keeps the deadline.",
    signal: false
  },
  {
    name: "Matchmaker",
    body: "Draws the names. Nobody sees the pairs.",
    signal: false
  },
  {
    name: "Interviewer",
    body: "Asks each person what they actually want.",
    signal: false
  },
  {
    name: "Gift Scout",
    body: "Finds ideas that fit the budget.",
    signal: false
  },
  {
    name: "Treasurer",
    body: "Collects each share. One reminder at most.",
    signal: false
  },
  {
    name: "Guardian",
    body: "Blocks anything that would leak who has whom.",
    signal: true
  },
  {
    name: "Santa",
    body: "Reveals the pairs when the round is ready.",
    signal: false
  }
] as const;
