import { createHash } from "node:crypto";
import { expect, type Download, type Page } from "@playwright/test";

const REGROW_WAIT_MS = 30_000;

const STARTUP_CRYSTAL_MARKS = [
  "frostbomb:first-flake-built",
  "frostbomb:first-frame-rendered",
] as const;

/** First crystal is built, rendered, and stats reflect it (not the shell placeholders). */
export async function waitForCrystalReady(page: Page, seed?: string): Promise<void> {
  if (seed) {
    await expect(page.locator("#seed-display")).toHaveText(seed, { ignoreCase: true });
  } else {
    await expect(page.locator("#seed-display")).not.toHaveText("·····");
  }
  await expect(page.locator("#stat-habit")).not.toHaveText("—");
  await page.waitForFunction(
    (marks) => {
      const scene = document.getElementById("scene");
      if (scene?.getAttribute("data-scene-nonblank") !== "true") return false;
      const found = new Set(performance.getEntriesByType("mark").map((entry) => entry.name));
      return marks.every((name) => found.has(name));
    },
    [...STARTUP_CRYSTAL_MARKS],
    { timeout: REGROW_WAIT_MS },
  );
}

/** Tweakpane chunk is loaded and lab bindings are interactive. */
export async function waitForLabPaneReady(page: Page): Promise<void> {
  await expect(page.locator("#lab-status")).toHaveText("ON", { timeout: REGROW_WAIT_MS });
  await expect(page.locator('#pane-mount .tp-lblv:has-text("Temp (°C)") input')).toBeVisible({
    timeout: REGROW_WAIT_MS,
  });
}

/** `copyLink()` only runs after the shell has a real crystal snapshot to serialize. */
export async function clickCopyLinkWhenReady(page: Page): Promise<void> {
  await waitForCrystalReady(page);
  await page.click("#btn-copy");
  await expectAnnouncerIncludes(page, "Link copied");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __copiedText: string | null }).__copiedText))
    .not.toBeNull();
}

interface NakayaDragSchedule {
  start: number;
  i: number;
  moves: number;
  stepMs: number;
  maxMovesPerTask: number;
}

/** 200 Nakaya moves on a 2 s / 10 ms schedule without one long page.evaluate grow chain. */
export async function runNakayaThrottleDrag(
  page: Page,
  box: { x: number; y: number; width: number; height: number },
): Promise<number> {
  await page.evaluate(() => {
    const start = performance.now();
    (window as unknown as { __nakayaDragSchedule: NakayaDragSchedule }).__nakayaDragSchedule = {
      start,
      i: 0,
      moves: 200,
      stepMs: 10,
      maxMovesPerTask: 3,
    };
  });
  for (;;) {
    const status = await page.evaluate(
      ({ x, y, w, h }) => {
        const schedule = (window as unknown as { __nakayaDragSchedule: NakayaDragSchedule })
          .__nakayaDragSchedule;
        const due = Math.min(
          schedule.moves,
          Math.floor((performance.now() - schedule.start) / schedule.stepMs) + 1,
        );
        const canvas = document.getElementById("nakaya-diagram");
        if (!canvas) throw new Error("no diagram");
        const end = Math.min(due, schedule.i + schedule.maxMovesPerTask);
        for (; schedule.i < end; schedule.i++) {
          const f = 0.2 + (0.6 * (schedule.i + 1)) / schedule.moves;
          canvas.dispatchEvent(
            new PointerEvent("pointermove", {
              clientX: x + w * f,
              clientY: y + h * f,
              buttons: 1,
              bubbles: true,
            }),
          );
        }
        if (schedule.i >= schedule.moves) return { done: true, waitSchedule: false };
        return { done: false, waitSchedule: schedule.i >= due };
      },
      { x: box.x, y: box.y, w: box.width, h: box.height },
    );
    if (status.done) break;
    if (status.waitSchedule) {
      await page.waitForFunction(() => {
        const schedule = (window as unknown as { __nakayaDragSchedule: NakayaDragSchedule })
          .__nakayaDragSchedule;
        const due = Math.min(
          schedule.moves,
          Math.floor((performance.now() - schedule.start) / schedule.stepMs) + 1,
        );
        return schedule.i < due;
      });
    }
  }
  return page.evaluate(
    () =>
      performance.now() -
      (window as unknown as { __nakayaDragSchedule: NakayaDragSchedule }).__nakayaDragSchedule.start,
  );
}

/** Wait until #seed-display shows a different seed than `previousSeed`. */
export async function waitForSeedChange(page: Page, previousSeed: string): Promise<string> {
  await page.waitForFunction(
    (prev) => {
      const text = document.getElementById("seed-display")?.textContent?.trim() ?? "";
      return text.length > 0 && text !== "·····" && text !== prev;
    },
    previousSeed,
    { timeout: REGROW_WAIT_MS },
  );
  return (await page.locator("#seed-display").textContent())?.trim() ?? "";
}

/** Record #a11y-announcer text across debounced clear/set cycles. */
export async function installAnnouncerSpy(page: Page): Promise<void> {
  await page.locator("#a11y-announcer").evaluate((el) => {
    const heard: string[] = [];
    (window as unknown as { __heard: string[] }).__heard = heard;
    new MutationObserver(() => {
      if (el.textContent) heard.push(el.textContent);
    }).observe(el, { childList: true, characterData: true, subtree: true });
  });
}

export async function expectAnnouncerIncludes(page: Page, text: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const heard = await page.evaluate(
          () => (window as unknown as { __heard?: string[] }).__heard,
        );
        if (heard?.some((message) => message.includes(text))) return true;
        return (await page.locator("#a11y-announcer").textContent())?.includes(text) ?? false;
      },
      { timeout: 15_000 },
    )
    .toBe(true);
}

export function glowCheckbox(page: Page) {
  return page.locator('.tp-lblv:has-text("Glow") input');
}

/** Lab Tweakpane loads asynchronously; wait for the Glow binding before asserting. */
export async function waitForGlowCheckbox(page: Page) {
  await page.waitForFunction(
    () => {
      for (const row of document.querySelectorAll(".tp-lblv")) {
        if (!row.textContent?.includes("Glow")) continue;
        if (row.querySelector("input")) return true;
      }
      return false;
    },
    { timeout: 30_000 },
  );
  return glowCheckbox(page);
}

// Captures whatever copyLink() writes to the clipboard without depending on
// real browser clipboard permissions (which are flaky in CI). Must be
// installed before the app script runs, so it's an init script rather than
// a post-load page.evaluate().
export async function stubClipboard(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __copiedText: string | null }).__copiedText = null;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          (window as unknown as { __copiedText: string | null }).__copiedText = text;
          return Promise.resolve();
        },
      },
    });
  });
}

export async function readDownload(
  download: Download,
): Promise<{ name: string; sha: string; body: Buffer }> {
  const stream = await download.createReadStream();
  if (!stream) throw new Error(`Empty download: ${download.suggestedFilename()}`);
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const body = Buffer.concat(chunks);
  await download.delete();
  return {
    name: download.suggestedFilename(),
    sha: createHash("sha256").update(body).digest("hex"),
    body,
  };
}

export interface HeldMeshExport {
  releaseExport: () => void;
  requested: Promise<void>;
}

/** Holds dynamic `mesh-export.ts` import until `releaseExport()` so tests can
 * regrow or toggle modes while the exporter is still loading. */
export async function withHeldMeshExport(
  page: Page,
  fn: (ctx: HeldMeshExport) => Promise<void>,
): Promise<void> {
  let releaseExport!: () => void;
  const exportGate = new Promise<void>((resolve) => {
    releaseExport = resolve;
  });
  let markRequested!: () => void;
  const requested = new Promise<void>((resolve) => {
    markRequested = resolve;
  });
  await page.route(/mesh-export\.ts/, async (route) => {
    markRequested();
    await exportGate;
    await route.continue();
  });
  try {
    await fn({ releaseExport, requested });
  } finally {
    await page.unroute(/mesh-export\.ts/);
  }
}
