import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

const screenshotDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "screenshots");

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
  await page.screenshot({
    path: path.join(screenshotDir, `${name}-${testInfo.project.name}.png`),
    fullPage: true
  });
}

// Software WebGL in headless Chromium slows the beat timers, so allow headroom.
const FULL_PLAY_MS = 150_000;

test("elf workshop plays the mock game", async ({ page }, testInfo) => {
  test.setTimeout(210_000);
  const problems = watchProblems(page);
  await page.goto("/live/MOCK");
  await expect(page.getByTestId("demo-data")).toHaveText("DEMO DATA");
  // No real telemetry in the mock game: the Nebius badge stays hidden rather than
  // showing fabricated latency/token numbers.
  await expect(page.locator("[data-nebius-badge='true']")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("tok/s");
  const stage = page.getByTestId("workshop-stage");
  await expect(stage).toBeVisible();
  if (testInfo.project.name === "mobile") {
    await expect(stage).toHaveAttribute("data-mode", "timeline", { timeout: 15_000 });
  }
  if (testInfo.project.name === "desktop") {
    await expect(stage).toHaveAttribute("data-mode", "scene", { timeout: 15_000 });
    // The canvas runs from under the top bar to the bottom of the viewport: no empty band.
    const box = await stage.boundingBox();
    const viewport = page.viewportSize();
    expect(box && viewport ? Math.abs(box.y + box.height - viewport.height) : Infinity).toBeLessThanOrEqual(1);
    const pageHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(pageHeight).toBeLessThanOrEqual((viewport?.height ?? 0) + 1);
  }
  const total = await stage.getAttribute("data-total");
  expect(Number(total)).toBeGreaterThan(5);
  await expect(stage).toHaveAttribute("data-played", total ?? "0", { timeout: FULL_PLAY_MS });
  await expect(stage).toHaveAttribute("data-kind", "payment");

  const feed = page.getByTestId("workshop-feed");
  await expect(feed).toContainText("Treasurer confirmed 1 payment.");
  await expect(feed).toContainText("Treasurer confirmed the budget.");
  await expect(feed).toContainText("Names stay hidden");
  await expect(feed).toContainText("Gift Scout found 3 candidates.");
  await expect(feed).not.toContainText("gives to");
  await expect(page.getByTestId("workshop-caption")).toHaveText("Treasurer: Treasurer confirmed 1 payment.");
  await expect(page.locator("body")).not.toContainText("gives to");
  await expect(page.locator("body")).not.toContainText("+447700900111");
  await expect(page.locator("body")).not.toContainText("+447700900222");
  await expect(page.locator("body")).not.toContainText("+447700900333");

  if (testInfo.project.name === "mobile") {
    // The 2D stage draws the speech bubble; in scene mode the 3D cast does.
    await expect(page.getByTestId("workshop-speech")).toBeVisible();
    await expect(page.getByTestId("workshop-speech")).toContainText("Treasurer confirmed 1 payment.");
    const toggle = page.getByRole("button", { name: /game details/i });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(feed).toBeVisible();
  }
  await saveShot(page, testInfo, "workshop");
  expect(problems).toEqual([]);
});

test("elf workshop lobby shows the start moment", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const problems = watchProblems(page);
  await page.goto("/live/MOCK?preview=lobby");
  await expect(page.getByTestId("demo-data")).toHaveText("DEMO DATA");
  await expect(page.locator("[data-nebius-badge='true']")).toHaveCount(0);
  const stage = page.getByTestId("workshop-stage");
  await expect(stage).toHaveAttribute("data-total", "3");
  await expect(stage).toHaveAttribute("data-played", "3", { timeout: 30_000 });
  await expect(page.getByTestId("start-game")).toHaveText(/start the game/i);
  await expect(page.getByTestId("player-count")).toContainText("03");
  if ((await stage.getAttribute("data-mode")) !== "scene") {
    await expect(page.getByTestId("player-bubble")).toHaveCount(3);
  }
  await expect(page.getByTestId("workshop-feed")).toContainText("A player joined. 3 in the workshop.");
  await expect(page.getByTestId("workshop-feed")).not.toContainText("Matchmaker");
  await expect(page.locator("body")).not.toContainText("gives to");
  await expect(page.locator("body")).not.toContainText("+447700900111");
  await saveShot(page, testInfo, "workshop-lobby");
  expect(problems).toEqual([]);
});

test("elf workshop mid-handoff frame", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "The 3D handoff frame is desktop only.");
  test.setTimeout(150_000);
  await page.goto("/live/MOCK");
  await expect(page.getByTestId("workshop-stage")).toHaveAttribute("data-mode", "scene", { timeout: 15_000 });
  await page.locator('[data-testid="workshop-stage"][data-handoff="true"]').waitFor({ timeout: 120_000 });
  await page.screenshot({ path: path.join(screenshotDir, "workshop-handoff-desktop.png") });
});
