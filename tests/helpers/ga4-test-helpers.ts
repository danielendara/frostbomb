import type { Ga4InstallDeps } from "../../src/analytics/ga4";
import {
  GA4_MEASUREMENT_ID,
  hasGtagScript,
  initializeGtagDataLayer,
  shouldInstallGa4,
} from "../../src/analytics/ga4";

export const GTAG_SCRIPT_URL = `https://www.googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}`;

const TEST_INJECTED_ATTR = "data-ga4-unit-test-injected";

/** Append a DOM marker without fetching gtag.js (happy-dom). */
export function testAppendGtagScript(doc: Document): void {
  if (ga4ScriptMarker(doc)) return;
  const marker = doc.createElement("meta");
  marker.setAttribute(TEST_INJECTED_ATTR, GTAG_SCRIPT_URL);
  doc.head.appendChild(marker);
}

export const ga4UnitTestDeps = { appendGtagScript: testAppendGtagScript };

export function ga4ScriptMarker(doc: Document): HTMLElement | null {
  return doc.querySelector(`meta[${TEST_INJECTED_ATTR}="${GTAG_SCRIPT_URL}"]`);
}

export function hasGa4Injection(doc: Document): boolean {
  return hasGtagScript(doc) || ga4ScriptMarker(doc) !== null;
}

/** Bypasses load scheduling; respects prod/hostname gates only. */
export function injectGa4ForTest(partial?: Partial<Ga4InstallDeps>): boolean {
  const win = partial?.win ?? window;
  const deps: Ga4InstallDeps = {
    isProd: partial?.isProd ?? false,
    hostname: partial?.hostname ?? win.location.hostname,
    doc: partial?.doc ?? document,
    win,
    scheduleIdle: partial?.scheduleIdle ?? ((cb) => cb()),
    appendGtagScript: partial?.appendGtagScript ?? testAppendGtagScript,
  };
  if (!shouldInstallGa4(deps.isProd, deps.hostname)) return false;
  if (hasGa4Injection(deps.doc)) return true;
  const w = deps.win as unknown as { gtag?: (...args: unknown[]) => void };
  initializeGtagDataLayer(deps.win);
  w.gtag?.("js", new Date());
  w.gtag?.("config", GA4_MEASUREMENT_ID);
  deps.appendGtagScript!(deps.doc);
  return true;
}