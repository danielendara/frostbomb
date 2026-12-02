import { scheduleIdleTask } from "../idle";

/** Public GA4 measurement ID for frostbomb.com (safe to commit). */
export const GA4_MEASUREMENT_ID = "G-G50Q7EKMKJ";

/** Minimum time after `load` before the deferred (post-LCP) injection path may run. */
export const GA4_POST_LOAD_DELAY_MS = 5_000;

const PRODUCTION_HOSTS = new Set(["frostbomb.com", "www.frostbomb.com"]);

const GTAG_SCRIPT_URL = `https://www.googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}`;

export function isGa4ProductionHost(hostname: string): boolean {
  return PRODUCTION_HOSTS.has(hostname.toLowerCase());
}

export function shouldInstallGa4(isProd: boolean, hostname: string): boolean {
  return isProd && isGa4ProductionHost(hostname);
}

export interface Ga4InstallDeps {
  isProd: boolean;
  hostname: string;
  doc: Document;
  win: Window & typeof globalThis;
  scheduleIdle: typeof scheduleIdleTask;
  appendGtagScript?: (doc: Document) => void;
  waitForLcpSettled?: (win: Window, cb: () => void) => void;
  postLoadDelayMs?: number;
  setTimeoutFn?: typeof setTimeout;
}

export function appendGtagScriptToDocument(doc: Document): void {
  const script = doc.createElement("script");
  script.async = true;
  script.src = GTAG_SCRIPT_URL;
  doc.head.appendChild(script);
}

export function initializeGtagDataLayer(win: Window & typeof globalThis): void {
  const w = win as Window & { dataLayer?: IArguments[]; gtag?: (...args: unknown[]) => void };
  w.dataLayer = w.dataLayer ?? [];
  w.gtag = function gtag() {
    // gtag.js replays queued calls via the `arguments` object, not rest arrays.
    /* eslint-disable prefer-rest-params */
    w.dataLayer!.push(arguments);
    /* eslint-enable prefer-rest-params */
  };
}

function injectGtag(doc: Document, win: Window & typeof globalThis, appendScript?: (doc: Document) => void): void {
  if (hasGtagScript(doc)) return;
  initializeGtagDataLayer(win);
  const w = win as Window & { gtag?: (...args: unknown[]) => void };
  w.gtag!("js", new Date());
  w.gtag!("config", GA4_MEASUREMENT_ID);

  const append = appendScript ?? appendGtagScriptToDocument;
  append(doc);
}

function defaultOnAfterLoad(win: Window, cb: () => void): void {
  if (win.document.readyState === "complete") {
    cb();
    return;
  }
  win.addEventListener("load", cb, { once: true });
}

/** Wait until an LCP entry exists or LCP observation is unavailable. */
export function waitForLcpSettled(win: Window, cb: () => void): void {
  if (!("PerformanceObserver" in win)) {
    cb();
    return;
  }
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    try {
      obs?.disconnect();
    } catch {
      /* already disconnected */
    }
    cb();
  };
  let obs: PerformanceObserver | undefined;
  try {
    obs = new PerformanceObserver(() => {
      finish();
    });
    obs.observe({ type: "largest-contentful-paint", buffered: true });
    const existing = win.performance.getEntriesByType("largest-contentful-paint");
    if (existing.length > 0) {
      finish();
      return;
    }
    win.setTimeout(() => finish(), 2_000);
  } catch {
    cb();
  }
}

type InjectionScheduleDeps = Pick<
  Ga4InstallDeps,
  "win" | "scheduleIdle" | "waitForLcpSettled" | "postLoadDelayMs" | "setTimeoutFn"
>;

function scheduleGa4Injection(
  deps: InjectionScheduleDeps,
  inject: () => void,
): () => void {
  const win = deps.win;
  const waitForLcp = deps.waitForLcpSettled ?? waitForLcpSettled;
  const setTimeoutFn = deps.setTimeoutFn ?? setTimeout;
  const delayMs = deps.postLoadDelayMs ?? GA4_POST_LOAD_DELAY_MS;

  let ran = false;
  let delayReady = false;
  let lcpReady = false;
  let delayTimer: ReturnType<typeof setTimeout> | undefined;

  const cleanupInteraction = () => {
    for (const type of ["pointerdown", "keydown", "touchstart"] as const) {
      win.removeEventListener(type, onInteract, true);
    }
  };

  const runInject = () => {
    if (ran) return;
    ran = true;
    cleanupInteraction();
    if (delayTimer !== undefined) clearTimeout(delayTimer);
    deps.scheduleIdle(inject);
  };

  const tryDelayedPath = () => {
    if (!delayReady || !lcpReady || ran) return;
    runInject();
  };

  const onInteract = () => runInject();

  for (const type of ["pointerdown", "keydown", "touchstart"] as const) {
    win.addEventListener(type, onInteract, { capture: true, once: true });
  }

  waitForLcp(win, () => {
    lcpReady = true;
    tryDelayedPath();
  });

  delayTimer = setTimeoutFn(() => {
    delayReady = true;
    tryDelayedPath();
  }, delayMs);

  return cleanupInteraction;
}

export function installGa4(partial?: Partial<Ga4InstallDeps>): () => void {
  const doc = partial?.doc ?? document;
  const win = partial?.win ?? window;
  const appendGtagScript = partial?.appendGtagScript ?? appendGtagScriptToDocument;
  const deps: Ga4InstallDeps = {
    isProd: partial?.isProd ?? import.meta.env.PROD,
    hostname: partial?.hostname ?? win.location.hostname,
    doc,
    win,
    scheduleIdle: partial?.scheduleIdle ?? scheduleIdleTask,
    appendGtagScript,
    waitForLcpSettled: partial?.waitForLcpSettled,
    postLoadDelayMs: partial?.postLoadDelayMs,
    setTimeoutFn: partial?.setTimeoutFn,
  };

  if (!shouldInstallGa4(deps.isProd, deps.hostname)) {
    return () => {};
  }

  let stopInteraction: (() => void) | undefined;
  defaultOnAfterLoad(deps.win, () => {
    stopInteraction = scheduleGa4Injection(deps, () => {
      injectGtag(deps.doc, deps.win, deps.appendGtagScript);
    });
  });

  return () => {
    stopInteraction?.();
  };
}

export function hasGtagScript(doc: Document): boolean {
  return [...doc.querySelectorAll("script")].some((el) => {
    const script = el as HTMLScriptElement;
    const attr = script.getAttribute("src");
    return attr === GTAG_SCRIPT_URL || script.src === GTAG_SCRIPT_URL;
  });
}