import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("Photo Mode removes skip link from tab order", async ({ page }) => {
  const skipLink = page.locator(".skip-link");

  await page.keyboard.press("h");
  await expect(page.locator(".masthead")).toHaveClass(/ui-hidden/);

  await page.keyboard.press("Tab");

  await expect(skipLink).not.toBeFocused();
  const activeIsSkip = await page.evaluate(() => {
    const el = document.activeElement;
    return el instanceof HTMLElement && el.classList.contains("skip-link");
  });
  expect(activeIsSkip).toBe(false);
});