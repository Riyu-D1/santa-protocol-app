import { afterEach, describe, expect, it } from "vitest";
import { runGiftScoutInSandbox, runMockGiftScout } from "./index";
import { LUXOR_MOCK_LABEL, type GiftScoutInput } from "./types";

const hikingInput: GiftScoutInput = {
  wish: "likes hiking, hates clutter",
  budget: 20,
  currency: "GBP"
};

const originalKey = process.env.LUXOR_API_KEY;
const originalMode = process.env.LUXOR_MODE;

afterEach(() => {
  if (originalKey === undefined) delete process.env.LUXOR_API_KEY;
  else process.env.LUXOR_API_KEY = originalKey;
  if (originalMode === undefined) delete process.env.LUXOR_MODE;
  else process.env.LUXOR_MODE = originalMode;
});

describe("mock Gift Scout adapter", () => {
  it("returns three deterministic mock listings under budget with the simulation label", async () => {
    const first = await runMockGiftScout(hikingInput);
    const second = await runMockGiftScout(hikingInput);

    expect(first).toEqual(second);
    expect(first.mode).toBe("mock");
    expect(first.label).toBe(LUXOR_MOCK_LABEL);
    expect(first.sessionId).toBeNull();
    expect(first.listings).toHaveLength(3);
    expect(first.listings.every((listing) => listing.price <= hikingInput.budget)).toBe(true);
    expect(first.steps.every((step) => step.status === "simulated" || step.status === "skipped")).toBe(true);
    expect(first.explanation).toContain(LUXOR_MOCK_LABEL);
  });

  it("changes the deterministic output when the wish or budget changes", async () => {
    const hiking = await runMockGiftScout(hikingInput);
    const reading = await runMockGiftScout({ ...hikingInput, wish: "loves reading, tea and quiet evenings" });
    const smallerBudget = await runMockGiftScout({ ...hikingInput, budget: 12 });

    expect(reading.listings.map((listing) => listing.title)).not.toEqual(
      hiking.listings.map((listing) => listing.title)
    );
    expect(smallerBudget.listings.map((listing) => listing.title)).not.toEqual(
      hiking.listings.map((listing) => listing.title)
    );
    expect(smallerBudget.listings.every((listing) => listing.price <= 12)).toBe(true);
  });

  it("is honest when a very small budget leaves fewer than three fixture items", async () => {
    const result = await runMockGiftScout({ wish: "likes hiking", budget: 1, currency: "GBP" });
    expect(result.listings).toHaveLength(0);
    expect(result.explanation).toContain("only 0 fixed catalogue items fit");
    expect(result.explanation).not.toContain("chose the three");
  });

  it("has a fixed failure fixture with an explained first failure", async () => {
    const result = await runMockGiftScout(hikingInput, { fixture: "failure" });

    expect(result.listings).toEqual([]);
    expect(result.error).toMatchObject({ step: "exec_search", exitCode: 23 });
    expect(result.explanation).toContain("First failure: exec search");
    expect(result.steps.find((step) => step.name === "read_results")?.status).toBe("skipped");
  });

  it("uses the mock automatically when the API key is missing or LUXOR_MODE=mock", async () => {
    delete process.env.LUXOR_API_KEY;
    delete process.env.LUXOR_MODE;
    await expect(runGiftScoutInSandbox(hikingInput)).resolves.toMatchObject({ mode: "mock", sessionId: null });

    process.env.LUXOR_API_KEY = "lx_validlooking123";
    process.env.LUXOR_MODE = "mock";
    await expect(runGiftScoutInSandbox(hikingInput)).resolves.toMatchObject({ mode: "mock", sessionId: null });
  });
});
