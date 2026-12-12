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

test("elf workshop plays the mock game", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const problems = watchProblems(page);
  await page.goto("/live/MOCK");
  await expect(page.getByTestId("demo-data")).toHaveText("DEMO DATA");
  await expect(page.locator("[data-nebius-badge='true']")).toBeVisible();
  const stage = page.getByTestId("workshop-stage");
  await expect(stage).toBeVisible();
  const total = await stage.getAttribute("data-total");
  expect(Number(total)).toBeGreaterThan(5);
  await expect(stage).toHaveAttribute("data-played", total ?? "0", { timeout: 20_000 });
  await expect(page.getByTestId("workshop-feed")).toContainText("Names stay hidden");
  await expect(page.getByTestId("workshop-feed")).toContainText("Gift Scout found 3 candidates.");
  await expect(page.getByTestId("workshop-feed")).toContainText("Contents stay private");
  await expect(page.getByTestId("workshop-feed")).not.toContainText("gives to");
  await expect(page.locator("body")).not.toContainText("+447700900111");
  if (testInfo.project.name === "mobile") {
    await expect(stage).toHaveAttribute("data-mode", "timeline");
  }
  if (testInfo.project.name === "desktop") {
    await expect(stage).toHaveAttribute("data-mode", "scene");
  }
  await expect(page.getByTestId("workshop-speech")).toBeVisible();
  await saveShot(page, testInfo, "workshop");
  expect(problems).toEqual([]);
});

test("elf workshop lobby shows the start moment", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const problems = watchProblems(page);
  await page.goto("/live/MOCK?preview=lobby");
  await expect(page.getByTestId("demo-data")).toHaveText("DEMO DATA");
  await expect(page.locator("[data-nebius-badge='true']")).toBeVisible();
  await expect(page.getByTestId("start-game")).toHaveText(/start the game/i);
  await expect(page.getByTestId("player-count")).toContainText("03");
  await expect(page.getByTestId("player-bubble")).toHaveCount(3);
  await expect(page.getByTestId("workshop-feed")).not.toContainText("gives to");
  await expect(page.locator("body")).not.toContainText("+447700900111");
  const stage = page.getByTestId("workshop-stage");
  const total = await stage.getAttribute("data-total");
  await expect(stage).toHaveAttribute("data-played", total ?? "0", { timeout: 15_000 });
  await saveShot(page, testInfo, "workshop-lobby");
  expect(problems).toEqual([]);
});
