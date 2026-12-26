import { test as base, expect } from "@playwright/test";

/**
 * `test` for specs that do not depend on full-quality rendering. The browser
 * reports data saver, so the app picks its LITE tier and each test draws less
 * on the CPU. Specs about rendering, exports, quality tiers, glow or startup
 * marks, and every smoke spec, import from "@playwright/test" instead.
 */
export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    await page.addInitScript(() => {
      const connection = (navigator as Navigator & { connection?: object }).connection;
      if (!connection) return;
      Object.defineProperty(Object.getPrototypeOf(connection), "saveData", {
        configurable: true,
        get: () => true,
      });
    });
    await use(page);
    // Fails if the app stops reading data saver and these specs drift back to RICH.
    if (testInfo.status !== testInfo.expectedStatus) return;
    await expect(page.locator("canvas#scene")).toHaveAttribute("data-quality", "lite");
  },
});

export { expect };
