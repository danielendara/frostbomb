import { scheduleIdleTask } from "../idle";

/** Public GA4 measurement ID for frostbomb.com (safe to commit). */
export const GA4_MEASUREMENT_ID = "G-G50Q7EKMKJ";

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
  /** Override script insertion (unit tests avoid happy-dom external fetch). */
  appendGtagScript?: (doc: Document) => void;
}

function defaultAppendGtagScript(doc: Document): void {
  const script = doc.createElement("script");
  script.async = true;
  script.src = GTAG_SCRIPT_URL;
  doc.head.appendChild(script);
}

function testFriendlyAppendGtagScript(doc: Document): void {
  const script = doc.createElement("script");
  script.setAttribute("async", "");
  script.setAttribute("data-test-ga4-src", GTAG_SCRIPT_URL);
  doc.head.appendChild(script);
}

function injectGtag(doc: Document, win: Window & typeof globalThis, appendScript?: (doc: Document) => void): void {
  if (hasGtagScript(doc)) return;
  const w = win as Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
  w.dataLayer = w.dataLayer ?? [];
  w.gtag = function gtag(...args: unknown[]) {
    w.dataLayer!.push(args);
  };
  w.gtag("js", new Date());
  w.gtag("config", GA4_MEASUREMENT_ID);

  const append = appendScript ?? defaultAppendGtagScript;
  append(doc);
}

function defaultOnAfterLoad(win: Window, cb: () => void): void {
  if (win.document.readyState === "complete") {
    cb();
    return;
  }
  win.addEventListener("load", cb, { once: true });
}

/** First user interaction or idle, whichever comes first. */
function whenIdleOrInteraction(win: Window, scheduleIdle: typeof scheduleIdleTask, cb: () => void): void {
  let ran = false;
  const run = () => {
    if (ran) return;
    ran = true;
    for (const type of ["pointerdown", "keydown", "touchstart"] as const) {
      win.removeEventListener(type, onInteract, true);
    }
    cb();
  };
  const onInteract = () => run();
  for (const type of ["pointerdown", "keydown", "touchstart"] as const) {
    win.addEventListener(type, onInteract, { capture: true, once: true });
  }
  scheduleIdle(run);
}

export function installGa4(partial?: Partial<Ga4InstallDeps>): () => void {
  const doc = partial?.doc ?? document;
  const win = partial?.win ?? window;
  const appendGtagScript = partial?.appendGtagScript ?? defaultAppendGtagScript;
  const deps: Ga4InstallDeps = {
    isProd: partial?.isProd ?? import.meta.env.PROD,
    hostname: partial?.hostname ?? win.location.hostname,
    doc,
    win,
    scheduleIdle: partial?.scheduleIdle ?? scheduleIdleTask,
    appendGtagScript,
  };

  if (!shouldInstallGa4(deps.isProd, deps.hostname)) {
    return () => {};
  }

  defaultOnAfterLoad(deps.win, () => {
    whenIdleOrInteraction(deps.win, deps.scheduleIdle, () => {
      injectGtag(deps.doc, deps.win, deps.appendGtagScript);
    });
  });

  return () => {};
}

/** Test hook: inject immediately when gates pass (bypasses load/idle). */
export function injectGa4ForTest(partial?: Partial<Ga4InstallDeps>): boolean {
  const win = partial?.win ?? window;
  const deps: Ga4InstallDeps = {
    isProd: partial?.isProd ?? import.meta.env.PROD,
    hostname: partial?.hostname ?? win.location.hostname,
    doc: partial?.doc ?? document,
    win,
    scheduleIdle: partial?.scheduleIdle ?? scheduleIdleTask,
  };
  if (!shouldInstallGa4(deps.isProd, deps.hostname)) return false;
  injectGtag(deps.doc, deps.win, partial?.appendGtagScript ?? defaultAppendGtagScript);
  return true;
}

export const ga4TestAppendGtagScript = testFriendlyAppendGtagScript;

export function hasGtagScript(doc: Document): boolean {
  return [...doc.querySelectorAll("script")].some((el) => {
    const script = el as HTMLScriptElement;
    const attr = script.getAttribute("src") ?? script.getAttribute("data-test-ga4-src");
    return attr === GTAG_SCRIPT_URL || script.src === GTAG_SCRIPT_URL;
  });
}