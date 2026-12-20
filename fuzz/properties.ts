// Bombadil resolves imports from this spec's directory.
import { always, eventually, now } from "@antithesishq/bombadil";
import { extract } from "@antithesishq/bombadil/browser";

// Include Bombadil's default browser checks and actions.
export * from "@antithesishq/bombadil/browser/defaults";

const PLACEHOLDER = "·····";

const view = extract((state) => {
  const doc = state.document;
  const url = new URL(state.window.location.href);
  const pressed = (id: string) =>
    doc.getElementById(id)?.getAttribute("aria-pressed") ?? null;
  return {
    urlSeed: url.searchParams.get("seed"),
    urlPink: url.searchParams.get("pink"),
    urlPrism: url.searchParams.get("prism"),
    seedDisplay: (doc.getElementById("seed-display")?.textContent ?? "").trim(),
    // Copy feedback temporarily replaces the seed label.
    seedFeedbackActive: doc.getElementById("seed-display")?.hasAttribute("data-original") ?? false,
    pinkPressed: pressed("btn-pink"),
    prismPressed: pressed("btn-prism"),
    bodyPink: doc.body?.classList.contains("pink-mode") ?? false,
    bodyPrism: doc.body?.classList.contains("prism-mode") ?? false,
    wordmark: (doc.querySelector("h1.wordmark")?.textContent ?? "").replace(/\s+/g, ""),
  };
});

// The URL and seed label update together, except during copy feedback.
function seedConsistent(): boolean {
  const v = view.current;
  if (!v.urlSeed || v.seedDisplay === "" || v.seedDisplay === PLACEHOLDER) return true;
  if (v.seedFeedbackActive) return true;
  return v.seedDisplay.toLowerCase() === v.urlSeed.toLowerCase();
}
export const urlSeedMatchesSeedDisplay = always(seedConsistent);

// Allow three seconds for coalesced URL updates.
function modesConsistent(): boolean {
  const v = view.current;
  const urlPink = v.urlPink === "1";
  const urlPrism = v.urlPrism === "1";
  // Wait for the buttons to expose their state.
  if (v.pinkPressed === null || v.prismPressed === null) return true;
  return (
    urlPink === (v.pinkPressed === "true") &&
    urlPink === v.bodyPink &&
    urlPrism === (v.prismPressed === "true") &&
    urlPrism === v.bodyPrism
  );
}
export const urlLookModesMatchToggles = always(
  now(modesConsistent).or(eventually(modesConsistent).within(3, "seconds")),
);

// Photo Mode keeps the wordmark heading in the DOM.
export const wordmarkHeadingPresent = always(() => view.current.wordmark === "frost·bomb");
