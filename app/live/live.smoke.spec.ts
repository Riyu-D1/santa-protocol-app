import { expect, test } from "@playwright/test";

test("MOCK live board masks phones and hides pairs", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/live/MOCK?moment=block");
  await expect(page.getByRole("region", { name: "Guardian block" })).toBeVisible();
  await expect(page.getByText(/blocked/i).first()).toBeVisible();
  await expect(page.getByText("G1")).toBeVisible();
  await expect(page.getByText("MOCK").first()).toBeVisible();
  await expect(page.getByText("Pairs stay hidden until reveal.")).toBeVisible();
  const text = await page.locator("body").innerText();
  expect(text).not.toContain("+447700900111");
  expect(text).toContain("+44 •••• •• 111");
  expect(errors).toEqual([]);
});
