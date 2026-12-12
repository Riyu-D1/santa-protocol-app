import { expect, test } from "@playwright/test";

test("MOCK live board masks phones and hides pairs", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/live/MOCK?moment=block");
  await expect(page.getByRole("region", { name: "Guardian block" })).toBeVisible();
  await expect(page.getByText(/blocked/i).first()).toBeVisible();
  await expect(page.getByText("G1")).toBeVisible();
  await expect(page.getByText("MOCK").first()).toBeVisible();
  await expect(page.getByTestId("workshop-stage")).toBeVisible();
  await expect(page.getByTestId("demo-data")).toHaveText("DEMO DATA");
  const text = await page.locator("body").innerText();
  expect(text).not.toContain("+447700900111");
  expect(text).toContain("+44 •••• •• 111");
  // Pairs stay hidden until reveal: no pairing words and no gift tags before the reveal.
  expect(text).not.toMatch(/gives to/i);
  expect(text).not.toMatch(/\bRevealed\b/);
  expect(errors).toEqual([]);
});
