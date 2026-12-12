import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { e2eAdminToken, e2eJoinNumber } from "./fixture-env";

const screenshotDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "screenshots");

function joinHrefPattern(number: string): RegExp {
  const escaped = number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^sms:${escaped}&body=JOIN$`);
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

test("live page renders with the MOCK feed", async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  await page.goto("/live");
  await expect(page.getByRole("heading", { name: "Live board" })).toBeVisible();
  await expect(page.getByText("MOCK data, not a count of real games.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Guardian block" })).toHaveAttribute("href", "/live/MOCK?moment=block");
  await noteLayout(page, testInfo, "live");
  await saveShot(page, testInfo, "live");

  await page.goto("/live/MOCK");
  await expect(page.getByRole("region", { name: "Agent activity" })).toBeVisible();
  await expect(page.getByText("MOCK North Pole desk")).toBeVisible();
  await expect(page.getByText("Budget poll is up. I'll close it at 9pm.")).toBeVisible();
  await expect(page.locator("body")).toContainText("+44 •••• •• 111");
  await expect(page.locator("body")).not.toContainText("+447700900111");
  await expect(page.locator("body")).not.toContainText("+447700900222");
  await expect(page.locator("body")).not.toContainText("+447700900333");
  await noteLayout(page, testInfo, "live-mock");
  await saveShot(page, testInfo, "live-mock");
  expect(problems).toEqual([]);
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

test("dashboard shows database counts", async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Games", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Players", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Referrals", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Live view" })).toHaveAttribute("href", "/live");
  await expect(page.locator("body")).toContainText("0");
  await expect(page.getByText("Database unavailable. Count is 0.")).toBeVisible();
  await noteLayout(page, testInfo, "dashboard");
  await saveShot(page, testInfo, "dashboard");
  expect(problems).toEqual([]);
});
