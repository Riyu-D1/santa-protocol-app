import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { e2eJoinNumber } from "./fixture-env";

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
  expect(overflows).toBe(false);
}

async function saveShot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.screenshot({
    path: path.join(screenshotDir, `${name}-${testInfo.project.name}.png`),
    fullPage: true
  });
}

test("invite page renders a labelled MOCK game with one-tap join and contact card links", async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  await page.goto("/j/MOCK");

  await expect(page.getByRole("heading", { name: "MOCK North Pole desk" })).toBeVisible();
  await expect(page.getByText("MOCK fixture")).toBeVisible();
  await expect(page.getByText("players joined")).toBeVisible();
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Join MOCK North Pole desk");
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /^https?:\/\/.*\/j\/MOCK\/opengraph-image/);
  await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute("content", "Santa Protocol");
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute("content", "en_GB");
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", /\/j\/MOCK$/);

  const join = page.getByTestId("join-sms-link");
  await expect(join).toBeVisible();
  await expect(join).toHaveText("Text JOIN to Santa");
  await expect(join).toHaveAttribute("href", `sms:${e2eJoinNumber}?&body=JOIN%20MOCK`);

  const contact = page.getByTestId("save-contact-link");
  await expect(contact).toBeVisible();
  await expect(contact).toHaveAttribute("href", "/api/contact.vcf");
  // The Santa line is a published service number and is shown in full;
  // masking is for player phone numbers only.
  await expect(page.locator("body")).toContainText("+44 7700 900 000");

  await noteLayout(page, testInfo, "invite-mock");
  await saveShot(page, testInfo, "invite-mock");
  expect(problems).toEqual([]);
});

test("invite social image is a large PNG", async ({ page }) => {
  const response = await page.request.get("/j/MOCK/opengraph-image");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("image/png");
  const body = await response.body();
  expect(body.subarray(1, 4).toString("ascii")).toBe("PNG");
  expect(body.readUInt32BE(16)).toBe(1200);
  expect(body.readUInt32BE(20)).toBe(630);
});

test("contact card downloads as a vCard from the running app", async ({ page }) => {
  const response = await page.request.get("/api/contact.vcf");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/vcard");
  expect(response.headers()["content-disposition"]).toBe('attachment; filename="santa.vcf"');
  const body = await response.text();
  expect(body).toContain("BEGIN:VCARD\r\nVERSION:3.0\r\n");
  expect(body).toContain(`TEL;TYPE=CELL,VOICE:${e2eJoinNumber}\r\n`);
  expect(body).toContain("END:VCARD\r\n");
});

test("malformed invite codes show the friendly not-found page", async ({ page }) => {
  const response = await page.goto("/j/bad_code");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Game not found" })).toBeVisible();
  await expect(page.getByText("Santa cannot find a game with that code.")).toBeVisible();
});
