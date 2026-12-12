import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { e2eAdminToken, e2eJoinNumber } from "./fixture-env";

const screenshotDir = path.join(path.dirname(fileURLToPath(import.meta.url)), ".output", "screenshots");

function joinHrefPattern(number: string): RegExp {
  const escaped = number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^sms:${escaped}\\?&body=JOIN$`);
}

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

async function noteLayout(page: Page, testInfo: TestInfo, label: string): Promise<void> {
  const box = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }));
  const overflows = box.scrollWidth > box.clientWidth + 1;
  testInfo.annotations.push({
    type: overflows ? "horizontal-scroll" : "layout",
    description: `${label}: ${box.scrollWidth}px content, ${box.clientWidth}px wide`
  });
}

async function saveShot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.screenshot({
    path: path.join(screenshotDir, `${name}-${testInfo.project.name}.png`),
    fullPage: true
  });
}

test("landing page loads and shows the JOIN link", async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  await page.goto("/");
  const join = page.getByTestId("join-link");
  await expect(join).toBeVisible();
  await expect(join).toHaveText("Text JOIN to Santa");
  await expect(join).toHaveAttribute("href", joinHrefPattern(e2eJoinNumber));
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Santa");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Protocol");
  // The illustrated thread plays in, then rests. Shoot that frame.
  const reveal = page.getByTestId("thread-reveal");
  await expect(reveal).toBeVisible();
  await expect(reveal).toHaveCSS("opacity", "1");
  await expect(page.getByText("Illustration", { exact: true })).toBeVisible();
  await noteLayout(page, testInfo, "landing");
  await saveShot(page, testInfo, "landing");
  expect(problems).toEqual([]);
});

test("live index explains boards are private and links the labelled demo", async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  await page.goto("/live");
  await expect(page.getByRole("heading", { name: "Live board" })).toBeVisible();
  await expect(page.getByText(/never listed publicly/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Demo board" })).toHaveAttribute("href", "/live/MOCK");
  await noteLayout(page, testInfo, "live");
  await saveShot(page, testInfo, "live");

  await page.goto("/live/MOCK");
  await expect(page.getByRole("region", { name: /Elf workshop/ })).toBeVisible();
  await expect(page.getByText("MOCK North Pole desk")).toBeVisible();
  await expect(page.getByTestId("demo-data")).toHaveText("DEMO DATA");
  await expect(page.getByTestId("player-count")).toContainText("03");
  // Privacy lockdown: first names only — never masked handles, never raw numbers, never pairs.
  await expect(page.locator("body")).not.toContainText("••••");
  await expect(page.locator("body")).not.toContainText("gives to");
  await expect(page.locator("body")).not.toContainText("+447700900111");
  await expect(page.locator("body")).not.toContainText("+447700900222");
  await expect(page.locator("body")).not.toContainText("+447700900333");
  await noteLayout(page, testInfo, "live-mock");
  await saveShot(page, testInfo, "live-mock");
  expect(problems).toEqual([]);
});

test("privacy, terms and how-it-works pages render and cross-link", async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  for (const [path, heading] of [
    ["/privacy", "Privacy notice"],
    ["/terms", "Terms of use"],
    ["/how-it-works", "How it works"]
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    await expect(page.locator("body")).toContainText("STOP");
    await noteLayout(page, testInfo, path);
    await saveShot(page, testInfo, path.replace("/", ""));
  }
  await page.goto("/privacy");
  await expect(page.getByRole("link", { name: "Terms" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("landing shows the opt-in disclosure and legal footer links", async ({ page }) => {
  await page.goto("/");
  const disclosure = page.getByTestId("opt-in-disclosure");
  await expect(disclosure).toBeVisible();
  await expect(disclosure).toContainText("Message and data rates may apply");
  await expect(disclosure).toContainText("STOP");
  await expect(disclosure.getByRole("link", { name: "privacy notice" })).toHaveAttribute("href", "/privacy");
  await expect(disclosure.getByRole("link", { name: "terms" })).toHaveAttribute("href", "/terms");
  // No sponsor or hackathon copy anywhere.
  await expect(page.locator("body")).not.toContainText("Powered by");
  await expect(page.locator("body")).not.toContainText("Merry Shipmas");
  // Hero copy names text messages, not any one vendor's channel.
  await expect(page.locator("main p").first()).toContainText("text message");
  await expect(page.locator("main p").first()).not.toContainText("iMessage");
  // The copy-number fallback names the real line for manual texting.
  await expect(page.locator("body")).toContainText("copy");
});

test("admin demo controls work in DEMO_MODE", async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Admin" })).toBeVisible();
  await page.getByLabel("Admin token").fill(e2eAdminToken);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("Demo mode", { exact: true })).toBeVisible();
  await expect(page.getByText("DEMO_MODE is off")).toHaveCount(0);
  const start = page.getByRole("button", { name: "Start demo game" });
  await expect(start).toBeEnabled();
  await expect(page.getByText("Demo games stay hidden until the database is configured.")).toBeVisible();
  await noteLayout(page, testInfo, "admin");
  await saveShot(page, testInfo, "admin");

  await page.getByLabel("Demo game name").fill("E2E demo round");
  await start.click();
  await expect(page).toHaveURL(/[?&]error=db(?:&|$)/);
  await expect(page.getByRole("status")).toContainText("The database is not configured, so nothing was changed.");
  await expect(page.getByRole("button", { name: "Start demo game" })).toBeEnabled();
  expect(problems).toEqual([]);
});
