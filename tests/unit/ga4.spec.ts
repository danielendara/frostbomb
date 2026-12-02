/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isGa4ProductionHost,
  GA4_MEASUREMENT_ID,
  GA4_POST_LOAD_DELAY_MS,
  appendGtagScriptToDocument,
  initializeGtagDataLayer,
  installGa4,
  shouldInstallGa4,
} from "../../src/analytics/ga4";
import {
  GTAG_SCRIPT_URL,
  ga4ScriptMarker,
  ga4UnitTestDeps,
  hasGa4Injection,
  injectGa4ForTest,
} from "../helpers/ga4-test-helpers";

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

describe("initializeGtagDataLayer", () => {
  afterEach(() => {
    delete (window as { dataLayer?: unknown; gtag?: unknown }).dataLayer;
    delete (window as { dataLayer?: unknown; gtag?: unknown }).gtag;
  });

  it("queues Arguments objects including config with the measurement id", () => {
    const w = window as unknown as { dataLayer?: IArguments[]; gtag?: (...args: unknown[]) => void };
    initializeGtagDataLayer(window);
    w.gtag!("js", new Date());
    w.gtag!("config", GA4_MEASUREMENT_ID);
    const layer = w.dataLayer!;
    expect(layer.length).toBeGreaterThanOrEqual(2);
    for (const entry of layer) {
      expect(Object.prototype.toString.call(entry)).toBe("[object Arguments]");
    }
    const config = layer.find((e) => e[0] === "config");
    expect(config?.[1]).toBe(GA4_MEASUREMENT_ID);
  });

  it("mutation proof: rest-array push is not valid gtag queue shape", () => {
    const broken: IArguments[] = [];
    const brokenGtag = (...args: unknown[]) => {
      broken.push(args as unknown as IArguments);
    };
    brokenGtag("config", GA4_MEASUREMENT_ID);
    expect(Object.prototype.toString.call(broken[0])).not.toBe("[object Arguments]");
    const w = window as unknown as { dataLayer?: IArguments[]; gtag?: (...args: unknown[]) => void };
    initializeGtagDataLayer(window);
    w.gtag!("config", GA4_MEASUREMENT_ID);
    expect(Object.prototype.toString.call(w.dataLayer![0])).toBe("[object Arguments]");
  });
});

describe("appendGtagScriptToDocument", () => {
  it("creates an async script pointing at gtag.js", () => {
    const created: Record<string, unknown> = { async: false, src: "" };
    vi.spyOn(document, "createElement").mockImplementation((tag) => {
      if (tag === "script") return created as unknown as HTMLScriptElement;
      return document.createElement(tag);
    });
    vi.spyOn(document.head, "appendChild").mockImplementation((node) => node);
    appendGtagScriptToDocument(document);
    expect(created.async).toBe(true);
    expect(created.src).toBe(GTAG_SCRIPT_URL);
  });
});

describe("installGa4 scheduling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.head.innerHTML = "";
    Object.defineProperty(document, "readyState", { configurable: true, value: "loading" });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.head.innerHTML = "";
  });

  it("does not inject before the load event", () => {
    installGa4({ isProd: true, hostname: "frostbomb.com", doc: document, win: window, ...ga4UnitTestDeps });
    expect(hasGa4Injection(document)).toBe(false);
  });

  it("does not inject at load plus idle before 5s post-load delay", () => {
    let lcpCb: (() => void) | undefined;
    const idleSpy = vi.fn((cb: () => void) => cb());
    installGa4({
      isProd: true,
      hostname: "frostbomb.com",
      doc: document,
      win: window,
      scheduleIdle: idleSpy,
      waitForLcpSettled: (_win, cb) => {
        lcpCb = cb;
      },
      postLoadDelayMs: GA4_POST_LOAD_DELAY_MS,
      setTimeoutFn: (fn: () => void, ms: number) => window.setTimeout(fn, ms),
      ...ga4UnitTestDeps,
    });
    window.dispatchEvent(new Event("load"));
    lcpCb?.();
    vi.advanceTimersByTime(GA4_POST_LOAD_DELAY_MS - 1);
    expect(idleSpy).not.toHaveBeenCalled();
    expect(hasGa4Injection(document)).toBe(false);
  });

  it("injects after load, LCP settled, and 5s delay followed by idle", () => {
    let lcpCb: (() => void) | undefined;
    const idleSpy = vi.fn((cb: () => void) => cb());
    installGa4({
      isProd: true,
      hostname: "frostbomb.com",
      doc: document,
      win: window,
      scheduleIdle: idleSpy,
      waitForLcpSettled: (_win, cb) => {
        lcpCb = cb;
      },
      postLoadDelayMs: GA4_POST_LOAD_DELAY_MS,
      setTimeoutFn: (fn: () => void, ms: number) => window.setTimeout(fn, ms),
      ...ga4UnitTestDeps,
    });
    window.dispatchEvent(new Event("load"));
    lcpCb?.();
    vi.advanceTimersByTime(GA4_POST_LOAD_DELAY_MS);
    expect(idleSpy).toHaveBeenCalledTimes(1);
    expect(hasGa4Injection(document)).toBe(true);
    expect(ga4ScriptMarker(document)?.getAttribute("data-ga4-unit-test-injected")).toBe(GTAG_SCRIPT_URL);
  });

  it("injects on first interaction before the delayed path", () => {
    let lcpCb: (() => void) | undefined;
    const idleSpy = vi.fn((cb: () => void) => cb());
    installGa4({
      isProd: true,
      hostname: "frostbomb.com",
      doc: document,
      win: window,
      scheduleIdle: idleSpy,
      waitForLcpSettled: (_win, cb) => {
        lcpCb = cb;
      },
      postLoadDelayMs: GA4_POST_LOAD_DELAY_MS,
      setTimeoutFn: (fn: () => void, ms: number) => window.setTimeout(fn, ms),
      ...ga4UnitTestDeps,
    });
    window.dispatchEvent(new Event("load"));
    vi.advanceTimersByTime(100);
    window.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(hasGa4Injection(document)).toBe(true);
    vi.advanceTimersByTime(GA4_POST_LOAD_DELAY_MS);
    lcpCb?.();
    expect(document.querySelectorAll("meta[data-ga4-unit-test-injected]").length).toBe(1);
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
      waitForLcpSettled: (_w, cb) => cb(),
      ...ga4UnitTestDeps,
    });
    installGa4({
      isProd: true,
      hostname: "localhost",
      doc: document,
      win: window,
      scheduleIdle: idleSpy,
      waitForLcpSettled: (_w, cb) => cb(),
      ...ga4UnitTestDeps,
    });
    vi.advanceTimersByTime(GA4_POST_LOAD_DELAY_MS);
    expect(idleSpy).not.toHaveBeenCalled();
    expect(hasGa4Injection(document)).toBe(false);
  });
});

describe("installGa4 gate regression", () => {
  afterEach(() => {
    document.head.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("injectGa4ForTest honors shouldInstallGa4 on localhost", () => {
    expect(injectGa4ForTest({ isProd: true, hostname: "localhost", doc: document, win: window })).toBe(false);
    expect(hasGa4Injection(document)).toBe(false);
  });
});

describe("isGa4ProductionHost (exact host)", () => {
  it("rejects subdomains and lookalike hosts", () => {
    for (const host of ["sub.frostbomb.com", "evilfrostbomb.com", "notfrostbomb.com", "frostbomb.com.evil.test", "frostbomb.co", "xn--frostbomb.com"]) {
      expect(isGa4ProductionHost(host)).toBe(false);
    }
    expect(isGa4ProductionHost("frostbomb.com")).toBe(true);
    expect(isGa4ProductionHost("WWW.FROSTBOMB.COM")).toBe(true);
  });
});