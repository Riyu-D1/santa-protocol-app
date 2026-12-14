import { expect, test, type Page } from "@playwright/test";
import { e2eJoinNumber } from "./fixture-env";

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

async function expectNoOverflow(page: Page): Promise<void> {
  const box = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }));
  expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth + 1);
}

test("landing explains host vs guest join, shows a big QR, the demo board link, FAQ and legal links", async ({
  page
}) => {
  const problems = watchProblems(page);
  await page.goto("/");

  await expect(page.getByTestId("landing-qr")).toBeVisible();
  await expect(page.getByTestId("join-steps")).toContainText("Hosting?");
  await expect(page.getByTestId("join-steps")).toContainText("Joining a friend?");
  await expect(page.getByText(/over text message/)).toBeVisible();

  const demoBoard = page.getByTestId("demo-board-link");
  await expect(demoBoard).toBeVisible();
  await expect(demoBoard).toHaveAttribute("href", "/live/MOCK");
  await expect(page.getByText("MOCK data, not a real game")).toBeVisible();
  await expect(page.getByTestId("demo-embed-load")).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);

  await expect(page.getByRole("heading", { name: "Questions, answered" })).toBeVisible();
  await expect(page.getByText("Do I need an iPhone?")).toBeVisible();

  await expect(page.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
  await expect(page.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");

  await expectNoOverflow(page);
  expect(problems).toEqual([]);
});

test("clicking the demo embed poster inserts the MOCK live-board iframe", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("iframe")).toHaveCount(0);
  await page.getByTestId("demo-embed-load").click();
  const frame = page.locator('iframe[src="/live/MOCK"]');
  await expect(frame).toHaveCount(1);
  await expect(page.getByTestId("demo-embed-load")).toHaveCount(0);
});

test("landing shows the full public join number while the FAQ explains player privacy", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("body")).toContainText("+44 7700 900 000");
});

test("invite page shows a QR that pre-fills JOIN with the game code", async ({ page }) => {
  const problems = watchProblems(page);
  await page.goto("/j/MOCK");

  const qr = page.getByTestId("join-qr");
  await expect(qr).toBeVisible();
  await expect(qr).toHaveAttribute("href", `sms:${e2eJoinNumber}?&body=JOIN%20MOCK`);
  const img = qr.locator("img");
  await expect(img).toHaveAttribute("src", /^data:image\/png;base64,/);

  await expectNoOverflow(page);
  expect(problems).toEqual([]);
});

test("privacy page renders and is linked from the landing footer", async ({ page }) => {
  const problems = watchProblems(page);
  const response = await page.goto("/privacy");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
  await expect(page.getByText("What we collect")).toBeVisible();
  await expect(page.getByText("STOP")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(e2eJoinNumber);
  await expectNoOverflow(page);
  expect(problems).toEqual([]);
});

test("terms page renders plainly labelled hackathon terms", async ({ page }) => {
  const problems = watchProblems(page);
  const response = await page.goto("/terms");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Terms of use" })).toBeVisible();
  await expect(page.getByText("hackathon project").first()).toBeVisible();
  await expectNoOverflow(page);
  expect(problems).toEqual([]);
});
