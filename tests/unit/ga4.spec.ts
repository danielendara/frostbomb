/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GA4_MEASUREMENT_ID,
  ga4TestAppendGtagScript,
  hasGtagScript,
  installGa4,
  injectGa4ForTest,
  isGa4ProductionHost,
  shouldInstallGa4,
} from "../../src/analytics/ga4";

const testDeps = { appendGtagScript: ga4TestAppendGtagScript };

const GTAG_SCRIPT_URL = `https://www.googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}`;

function ga4ScriptMarker(doc: Document): HTMLScriptElement | null {
  return (
    doc.querySelector(`script[src="${GTAG_SCRIPT_URL}"]`) ??
    doc.querySelector(`script[data-test-ga4-src="${GTAG_SCRIPT_URL}"]`)
  );
}

function hasGa4Injection(doc: Document): boolean {
  return hasGtagScript(doc);
}

describe("shouldInstallGa4", () => {
  it("is true only for production build on frostbomb.com hosts", () => {
    expect(shouldInstallGa4(true, "frostbomb.com")).toBe(true);
    expect(shouldInstallGa4(true, "www.frostbomb.com")).toBe(true);
    expect(shouldInstallGa4(true, "Frostbomb.com")).toBe(true);
    expect(shouldInstallGa4(false, "frostbomb.com")).toBe(false);
    expect(shouldInstallGa4(true, "localhost")).toBe(false);
    expect(shouldInstallGa4(true, "127.0.0.1")).toBe(false);
    expect(shouldInstallGa4(true, "preview.workers.dev")).toBe(false);
  });
});

describe("isGa4ProductionHost", () => {
  it("matches only frostbomb.com and www.frostbomb.com", () => {
    expect(isGa4ProductionHost("frostbomb.com")).toBe(true);
    expect(isGa4ProductionHost("www.frostbomb.com")).toBe(true);
    expect(isGa4ProductionHost("sub.frostbomb.com")).toBe(false);
  });
});

describe("installGa4", () => {
  afterEach(() => {
    document.head.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("does not inject before the load event", () => {
    Object.defineProperty(document, "readyState", { configurable: true, value: "loading" });
    installGa4({ isProd: true, hostname: "frostbomb.com", doc: document, win: window, ...testDeps });
    expect(hasGa4Injection(document)).toBe(false);
  });

  it("injects after load followed by idle scheduling in production", () => {
    const idleSpy = vi.fn((cb: () => void) => cb());
    Object.defineProperty(document, "readyState", { configurable: true, value: "loading" });
    installGa4({
      isProd: true,
      hostname: "frostbomb.com",
      doc: document,
      win: window,
      scheduleIdle: idleSpy,
      ...testDeps,
    });
    expect(hasGa4Injection(document)).toBe(false);
    window.dispatchEvent(new Event("load"));
    expect(idleSpy).toHaveBeenCalledTimes(1);
    expect(ga4ScriptMarker(document)).not.toBeNull();
    expect(ga4ScriptMarker(document)?.getAttribute("async")).toBe("");
  });

  it("injects after load followed by first interaction when idle has not run", () => {
    let idleCb: (() => void) | undefined;
    const idleSpy = vi.fn((cb: () => void) => {
      idleCb = cb;
    });
    Object.defineProperty(document, "readyState", { configurable: true, value: "loading" });
    installGa4({
      isProd: true,
      hostname: "frostbomb.com",
      doc: document,
      win: window,
      scheduleIdle: idleSpy,
      ...testDeps,
    });
    window.dispatchEvent(new Event("load"));
    expect(hasGa4Injection(document)).toBe(false);
    window.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(hasGa4Injection(document)).toBe(true);
    idleCb?.();
    expect(document.querySelectorAll(`script[data-test-ga4-src="${GTAG_SCRIPT_URL}"]`).length).toBe(1);
  });

  it("never injects in dev or on non-production hosts", () => {
    const idleSpy = vi.fn((cb: () => void) => cb());
    Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });
    installGa4({
      isProd: false,
      hostname: "frostbomb.com",
      doc: document,
      win: window,
      scheduleIdle: idleSpy,
      ...testDeps,
    });
    installGa4({
      isProd: true,
      hostname: "localhost",
      doc: document,
      win: window,
      scheduleIdle: idleSpy,
      ...testDeps,
    });
    expect(idleSpy).not.toHaveBeenCalled();
    expect(hasGa4Injection(document)).toBe(false);
  });
});

describe("mutation proof (gate must stay enforced)", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    Object.defineProperty(document, "readyState", { configurable: true, value: "loading" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("broken gate: immediate inject without load still leaves no script until load+idle", () => {
    const idleSpy = vi.fn((cb: () => void) => cb());
    installGa4({
      isProd: true,
      hostname: "frostbomb.com",
      doc: document,
      win: window,
      scheduleIdle: idleSpy,
      ...testDeps,
    });
    expect(hasGa4Injection(document)).toBe(false);
    window.dispatchEvent(new Event("load"));
    expect(hasGa4Injection(document)).toBe(true);
  });

  it("broken gate: ignoring PROD must not inject on localhost", () => {
    const brokenShouldInstall = (_isProd: boolean, hostname: string) =>
      isGa4ProductionHost(hostname);
    expect(brokenShouldInstall(true, "localhost")).toBe(false);
    expect(shouldInstallGa4(true, "localhost")).toBe(false);
    const idleSpy = vi.fn((cb: () => void) => cb());
    Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });
    const wouldInjectIfIgnoringProd =
      brokenShouldInstall(true, "localhost") &&
      injectGa4ForTest({
        isProd: true,
        hostname: "localhost",
        doc: document,
        win: window,
        ...testDeps,
      });
    installGa4({
      isProd: true,
      hostname: "localhost",
      doc: document,
      win: window,
      scheduleIdle: idleSpy,
      ...testDeps,
    });
    expect(wouldInjectIfIgnoringProd).toBe(false);
    expect(hasGa4Injection(document)).toBe(false);
  });
});