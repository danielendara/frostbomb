import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const TESTS = resolve(__dirname, "..");

// Non-smoke browser specs that stay off the LITE fixture, each with its reason.
const FULL_QUALITY_SPECS: Record<string, string> = {
  "auto-rotate-freeze.spec.ts": "measures the rendered crystal's rotation frame by frame",
  "canvas-touch.spec.ts": "drives touch and drag gestures on the scene canvas",
  "glow-reload.spec.ts": "covers the Glow preference across reloads",
  "glow-shortcut.spec.ts": "covers the Glow keyboard shortcut",
  "lab-mode-smoothness.spec.ts": "watches growth animation while Lab sliders change",
  "quality-demotion-notice.spec.ts": "needs RICH to show the demotion to LITE",
  "quality-tier.spec.ts": "asserts which quality tier the app picks",
  "reduced-motion.spec.ts": "covers startup animation under reduced motion",
  "rotate-pause-popstate.spec.ts": "covers rotation around a held 3D export",
  "rotate-pref-transient.spec.ts": "covers the rotate preference around a held 3D export",
  "shortcuts.spec.ts": "covers shortcut animation feedback",
};

const LITE_TEST_IMPORT = /^import\s*\{[^}]*\btest\b[^}]*\}\s*from\s*["']\.\/lite-fixtures["']/m;

// Smoke specs (the sequential-smoke project's testMatch) always run on full quality.
const specsOffLite = readdirSync(TESTS)
  .filter((file) => file.endsWith(".spec.ts") && !file.endsWith(".smoke.spec.ts"))
  .filter((file) => !LITE_TEST_IMPORT.test(readFileSync(resolve(TESTS, file), "utf8")))
  .sort();

describe("lite tier coverage of browser specs", () => {
  it("has every spec off the LITE fixture on the allow-list", () => {
    const unlisted = specsOffLite.filter((file) => !(file in FULL_QUALITY_SPECS));
    expect(
      unlisted,
      `Import test from "./lite-fixtures", or add to FULL_QUALITY_SPECS with a reason: ${unlisted.join(", ")}`,
    ).toEqual([]);
  });

  it("has no stale allow-list entry", () => {
    const stale = Object.keys(FULL_QUALITY_SPECS).filter((file) => !specsOffLite.includes(file));
    expect(
      stale,
      `Remove from FULL_QUALITY_SPECS (spec is gone or now uses the LITE fixture): ${stale.join(", ")}`,
    ).toEqual([]);
  });
});
