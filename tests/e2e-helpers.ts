import { createHash } from "node:crypto";
import { expect, type Download, type Page } from "@playwright/test";

const REGROW_WAIT_MS = 30_000;
const LAB_STATUS_ON_TIMEOUT_MS = 15_000;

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
  await expect(page.locator("#lab-status")).toHaveText("ON", { timeout: LAB_STATUS_ON_TIMEOUT_MS });
  await expect(page.locator('#pane-mount .tp-lblv:has-text("Temp (°C)") input')).toBeVisible({
    timeout: REGROW_WAIT_MS,
  });
}

/** `copyLink()` only runs after the shell has a real crystal snapshot to serialize. */
export async function clickCopyLinkWhenReady(page: Page): Promise<void> {
  await waitForCrystalReady(page);
  await installAnnouncerSpy(page);
  const heardBefore = await page.evaluate(
    () => (window as unknown as { __heard?: string[] }).__heard?.length ?? 0,
  );
  const stubCallsBefore = await page.evaluate(
    () =>
      (window as unknown as { __clipboardStubWriteTextCalls?: number }).__clipboardStubWriteTextCalls ??
      0,
  );
  await page.evaluate(() => {
    (window as unknown as { __copiedText: string | null }).__copiedText = null;
    (window as unknown as { __clipboardExecCommandCopyUsed: boolean }).__clipboardExecCommandCopyUsed =
      false;
  });
  await page.click("#btn-copy");
  await expect
    .poll(() =>
      page.evaluate((before) => {
        const usedFallback =
          (window as unknown as { __clipboardExecCommandCopyUsed?: boolean }).__clipboardExecCommandCopyUsed ===
          true;
        const stubCalled =
          ((window as unknown as { __clipboardStubWriteTextCalls?: number }).__clipboardStubWriteTextCalls ??
            0) > before;
        return usedFallback || stubCalled;
      }, stubCallsBefore),
    )
    .toBe(true);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __clipboardExecCommandCopyUsed?: boolean }).__clipboardExecCommandCopyUsed ===
        true,
    ),
    "copy used the execCommand fallback, not the clipboard stub",
  ).toBe(false);
  await expectAnnouncerIncludes(page, "Link copied", { heardSince: heardBefore });
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __copiedText: string | null }).__copiedText))
    .not.toBeNull();
}

/** 200 Nakaya moves on a 2 s / 10 ms schedule, batched like a busy browser catch-up task. */
export async function runNakayaThrottleDrag(
  page: Page,
  box: { x: number; y: number; width: number; height: number },
): Promise<number> {
  return page.evaluate(
    ({ x, y, w, h }) =>
      new Promise<number>((resolve) => {
        const canvas = document.getElementById("nakaya-diagram")!;
        const MOVES = 200;
        const STEP_MS = 10;
        const start = performance.now();
        let i = 0;
        const tick = () => {
          const due = Math.min(MOVES, Math.floor((performance.now() - start) / STEP_MS) + 1);
          for (; i < due; i++) {
            const f = 0.2 + (0.6 * (i + 1)) / MOVES;
            canvas.dispatchEvent(
              new PointerEvent("pointermove", {
                clientX: x + w * f,
                clientY: y + h * f,
                buttons: 1,
                bubbles: true,
              }),
            );
          }
          if (i < MOVES) setTimeout(tick, Math.max(0, start + i * STEP_MS - performance.now()));
          else resolve(performance.now() - start);
        };
        tick();
      }),
    { x: box.x, y: box.y, w: box.width, h: box.height },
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

/** Whether announcer text counts as heard. When `heardOnly` is set, stale live-region text is ignored. */
export function announcerIncludesHeard(
  heard: string[] | undefined,
  heardSince: number,
  text: string,
  liveRegionText: string | null,
  heardOnly = false,
): boolean {
  const slice = heard?.slice(heardSince) ?? [];
  if (slice.some((message) => message.includes(text))) return true;
  if (heardOnly) return false;
  return liveRegionText?.includes(text) ?? false;
}

/** Record every non-empty #a11y-announcer write (including debounced 50 ms sets). */
export async function installAnnouncerSpy(page: Page): Promise<void> {
  await page.locator("#a11y-announcer").evaluate((el) => {
    const heard: string[] = [];
    (window as unknown as { __heard: string[] }).__heard = heard;
    const nativeDesc =
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "textContent") ??
      Object.getOwnPropertyDescriptor(Node.prototype, "textContent");
    if (!nativeDesc?.get || !nativeDesc.set) {
      new MutationObserver(() => {
        if (el.textContent) heard.push(el.textContent);
      }).observe(el, { childList: true, characterData: true, subtree: true });
      return;
    }
    Object.defineProperty(el, "textContent", {
      configurable: true,
      enumerable: nativeDesc.enumerable,
      get() {
        return nativeDesc.get!.call(el);
      },
      set(value) {
        nativeDesc.set!.call(el, value);
        if (value) heard.push(value);
      },
    });
  });
}

export async function expectAnnouncerIncludes(
  page: Page,
  text: string,
  options?: { heardSince?: number },
): Promise<void> {
  const heardSince = options?.heardSince ?? 0;
  const heardOnly = options !== undefined && "heardSince" in options;
  await expect
    .poll(
      async () => {
        const heard = await page.evaluate(
          () => (window as unknown as { __heard?: string[] }).__heard ?? [],
        );
        const liveRegionText = await page.locator("#a11y-announcer").textContent();
        return announcerIncludesHeard(heard, heardSince, text, liveRegionText, heardOnly);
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
    (window as unknown as { __clipboardStubWriteTextCalls: number }).__clipboardStubWriteTextCalls = 0;
    (window as unknown as { __clipboardExecCommandCopyUsed?: boolean }).__clipboardExecCommandCopyUsed =
      false;
    const stubApi = {
      writeText: (text: string) => {
        (window as unknown as { __copiedText: string | null }).__copiedText = text;
        (window as unknown as { __clipboardStubWriteTextCalls: number }).__clipboardStubWriteTextCalls++;
        return Promise.resolve();
      },
      readText: () => Promise.resolve(""),
    };
    const navProto = Navigator.prototype as Navigator & { clipboard?: Clipboard };
    for (const target of [navProto, navigator as Navigator & { clipboard?: Clipboard }]) {
      try {
        const desc = Object.getOwnPropertyDescriptor(target, "clipboard");
        if (desc?.configurable) {
          Reflect.deleteProperty(target, "clipboard");
        }
        Object.defineProperty(target, "clipboard", {
          configurable: true,
          enumerable: true,
          get() {
            return stubApi;
          },
        });
      } catch {
        // Install on the other target when one descriptor is locked down.
      }
    }
    (window as unknown as { __clipboardStubInstalled: boolean }).__clipboardStubInstalled =
      navigator.clipboard === stubApi;
    const nativeExecCommand = Document.prototype.execCommand;
    Document.prototype.execCommand = function (command: string, ...rest: unknown[]) {
      if (command === "copy") {
        (window as unknown as { __clipboardExecCommandCopyUsed: boolean }).__clipboardExecCommandCopyUsed =
          true;
      }
      return nativeExecCommand.call(this, command, ...(rest as [boolean?, string?]));
    };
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
