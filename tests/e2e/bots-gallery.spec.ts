import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

const screenshotDir = path.join(path.dirname(fileURLToPath(import.meta.url)), ".output", "screenshots");

const states = ["idle", "walk", "work", "handoff", "celebrate"] as const;
const agents = ["santa", "interviewer", "giftscout", "matchmaker"] as const;

function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => {
    problems.push(error.message);
  });
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  return problems;
}

async function saveShot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  // The required artifact is the exact path screenshots/bots-gallery.png, so only
  // the desktop project writes the bare name. Other projects write a suffixed file
  // and can never overwrite it nondeterministically.
  const file = testInfo.project.name === "desktop" ? `${name}.png` : `${name}-${testInfo.project.name}.png`;
  await page.screenshot({
    path: path.join(screenshotDir, file),
    fullPage: true
  });
}

async function expectNoHorizontalOverflow(page: Page, testInfo: TestInfo, label: string): Promise<void> {
  const box = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }));
  const overflows = box.scrollWidth > box.clientWidth + 1;
  testInfo.annotations.push({
    type: overflows ? "horizontal-scroll" : "layout",
    description: `${label}: ${box.scrollWidth}px content, ${box.clientWidth}px wide`
  });
  expect(overflows).toBe(false);
}

test("bots gallery shows every agent in every state", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const problems = watchProblems(page);
  await page.goto("/live/_dev/bots");

  const gallery = page.getByTestId("bots-gallery");
  await expect(gallery).toBeVisible();
  await expect(page.getByTestId("bots-ready")).toBeVisible({ timeout: 20_000 });

  // Exactly one row per state, five rows in total.
  await expect(page.locator('[data-testid="bot-state-row"]')).toHaveCount(states.length);
  for (const state of states) {
    await expect(page.locator(`[data-testid="bot-state-row"][data-state="${state}"]`)).toHaveCount(1);
  }

  // Exactly one card per agent/state pair, 20 cards in total.
  await expect(page.locator('[data-testid="bot-card"]')).toHaveCount(states.length * agents.length);
  for (const state of states) {
    for (const agent of agents) {
      await expect(
        page.locator(`[data-testid="bot-card"][data-agent="${agent}"][data-state="${state}"]`)
      ).toHaveCount(1);
    }
  }

  const visibleNames = page.getByTestId("bot-agent-name");
  await expect(visibleNames).toHaveCount(states.length * agents.length);
  await expect(page.getByText("Matchmaker").first()).toBeVisible();
  const clipping = await visibleNames.evaluateAll((nodes) =>
    nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.textContent)
  );
  expect(clipping).toEqual([]);

  // Give WebGL a moment to paint real frames and upload textures, then every
  // canvas on the gallery (one per state row, so plausibly five) must be visible.
  await page.waitForTimeout(1_000);
  const canvases = gallery.locator("canvas");
  const canvasCount = await canvases.count();
  testInfo.annotations.push({ type: "canvas-count", description: `bots gallery: ${canvasCount} canvas(es)` });
  expect(canvasCount).toBeGreaterThan(0);
  for (let index = 0; index < canvasCount; index += 1) {
    await expect(canvases.nth(index)).toBeVisible();
  }

  // The draw-call hook is optional, but when it is implemented the honest count
  // must stay inside the draw-call budget.
  const drawCallCount = page.getByTestId("draw-call-count");
  if ((await drawCallCount.count()) > 0) {
    const attribute = await drawCallCount.first().getAttribute("data-calls");
    const raw = (attribute ?? (await drawCallCount.first().textContent()) ?? "").trim();
    const calls = Number.parseInt(raw, 10);
    testInfo.annotations.push({ type: "draw-calls", description: `bots gallery draw calls: ${raw}` });
    expect(Number.isNaN(calls)).toBe(false);
    expect(calls).toBeLessThan(60);
  } else {
    testInfo.annotations.push({ type: "draw-calls", description: "bots gallery: draw-call-count hook absent" });
  }

  await saveShot(page, testInfo, "bots-gallery");
  await expectNoHorizontalOverflow(page, testInfo, "bots-gallery");
  expect(problems).toEqual([]);
});

test("public MOCK bot gallery route resolves without game data", async ({ page }) => {
  await page.goto("/live/MOCK/bots");
  await expect(page.getByTestId("bots-gallery")).toBeVisible();
  await expect(page.getByText("no live data", { exact: false })).toBeVisible();
  await expect(page.locator('[data-testid="bot-card"]')).toHaveCount(states.length * agents.length);
});
