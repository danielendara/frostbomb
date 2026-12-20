import { test, expect } from "@playwright/test";

test("growing a new crystal during Copied! feedback keeps the header seed, URL and aria-label in sync", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    (window as Window & { __FROSTBOMB_LABEL_TIMEOUT__?: number }).__FROSTBOMB_LABEL_TIMEOUT__ = 600;
  });
  await page.goto("/?seed=abcde");
  const display = page.locator("#seed-display");
  await expect(display).toHaveText("abcde");

  await page.click("#btn-copy");
  await expect(display).toHaveText("Copied!");
  await page.click("#refresh");

  await expect.poll(() => new URL(page.url()).searchParams.get("seed")).not.toBe("abcde");
  const newSeed = new URL(page.url()).searchParams.get("seed")!;

  await expect(display).toHaveText(newSeed, { timeout: 5000 });
  await page.waitForTimeout(900);
  await expect(display).toHaveText(newSeed);
  await expect(page.locator("#btn-seed")).toHaveAttribute(
    "aria-label",
    `Copy share link for seed ${newSeed}`,
  );
});
