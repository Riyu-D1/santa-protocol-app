import { selectMockListings } from "./mock-catalog";
import { LUXOR_MOCK_LABEL, type GiftScoutInput, type GiftScoutRunResult, type GiftScoutStep } from "./types";

export type MockFixture = "success" | "failure";

function simulatedSteps(kind: MockFixture): GiftScoutStep[] {
  const simulated = (name: GiftScoutStep["name"], command: string): GiftScoutStep => ({
    name,
    status: "simulated",
    durationMs: 0,
    command,
    detail: "Simulated locally; no command reached a sandbox."
  });

  const steps = [
    simulated("create_sandbox", "LuxorSandbox.create"),
    simulated("write_script", "session.writeFile(/home/tenki/giftscout-search.cjs)"),
    simulated("write_input", "session.writeFile(/home/tenki/giftscout-input.json)")
  ];

  if (kind === "failure") {
    steps.push({
      name: "exec_search",
      status: "failed",
      durationMs: 0,
      command: "node /home/tenki/giftscout-search.cjs",
      exitCode: 23,
      detail: "Fixed mock failure fixture: simulated product search timeout."
    });
    steps.push({
      name: "read_results",
      status: "skipped",
      durationMs: 0,
      command: "session.readFile(/home/tenki/giftscout-results.json)",
      detail: "Skipped because exec_search failed."
    });
  } else {
    steps.push(simulated("exec_search", "node /home/tenki/giftscout-search.cjs"));
    steps.push(simulated("read_results", "session.readFile(/home/tenki/giftscout-results.json)"));
  }

  steps.push(simulated("terminate", "session.close"));
  return steps;
}

export async function runMockGiftScout(
  input: GiftScoutInput,
  options: { fixture?: MockFixture } = {}
): Promise<GiftScoutRunResult> {
  const fixture = options.fixture ?? "success";
  const steps = simulatedSteps(fixture);

  if (fixture === "failure") {
    return {
      mode: "mock",
      label: LUXOR_MOCK_LABEL,
      sessionId: null,
      steps,
      listings: [],
      explanation:
        `${LUXOR_MOCK_LABEL}: the fixed failure fixture stops at exec search. First failure: exec search, ` +
        "exit code 23, stderr summary: simulated product search timeout. No sandbox or shop was contacted.",
      error: {
        step: "exec_search",
        message: "Fixed mock failure fixture: simulated product search timeout.",
        exitCode: 23,
        stderrSummary: "simulated product search timeout"
      }
    };
  }

  const listings = selectMockListings(input);
  const interest = input.wish.length > 90 ? `${input.wish.slice(0, 89)}…` : input.wish;
  const selection =
    listings.length === 3
      ? `and chose the three highest-scoring items under ${input.budget} ${input.currency}.`
      : `but only ${listings.length} fixed catalogue item${listings.length === 1 ? "" : "s"} fit under ${input.budget} ${input.currency}.`;

  return {
    mode: "mock",
    label: LUXOR_MOCK_LABEL,
    sessionId: null,
    steps,
    listings,
    explanation:
      `${LUXOR_MOCK_LABEL}: no sandbox was started and no shop was contacted. A deterministic offline fixture ` +
      `read the wish (“${interest}”), scored a fixed catalogue for matching interests, penalised disliked or cluttery items, ` +
      `${selection}`,
  };
}
