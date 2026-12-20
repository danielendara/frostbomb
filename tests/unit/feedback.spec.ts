/** @vitest-environment happy-dom */
import { afterEach, expect, it, vi } from "vitest";
import { setTemporaryLabel, setText } from "../../src/ui/feedback";

afterEach(() => {
  vi.useRealTimers();
  delete window.__FROSTBOMB_LABEL_TIMEOUT__;
});

it("restarts temporary feedback without storing timer ids in the DOM", () => {
  vi.useFakeTimers();
  window.__FROSTBOMB_LABEL_TIMEOUT__ = 100;
  document.body.innerHTML = '<button id="action" aria-label="Original"><span class="action-btn__label">Original</span></button>';
  const button = document.getElementById("action")!;
  setTemporaryLabel("action", "First");
  expect(button.hasAttribute("data-timeout-id")).toBe(false);
  vi.advanceTimersByTime(80);
  setTemporaryLabel("action", "Second");
  vi.advanceTimersByTime(20);
  expect(button.textContent).toBe("Second");
  vi.advanceTimersByTime(80);
  expect(button.textContent).toBe("Original");
  expect(button.getAttribute("aria-label")).toBe("Original");
});

it("keeps the latest text when the label changes during temporary feedback", () => {
  vi.useFakeTimers();
  document.body.innerHTML =
    '<button id="btn-seed" aria-label="Copy share link for seed abcde"><span id="seed-display">abcde</span></button>';
  const label = document.getElementById("seed-display")!;
  setText("seed-display", "abcde");

  setTemporaryLabel("btn-seed", "Copied!", "✓", false, true);
  vi.advanceTimersByTime(300);
  setText("seed-display", "ye8hu");

  vi.advanceTimersByTime(2000);
  expect(label.textContent).toBe("ye8hu");
  expect(label.hasAttribute("data-original")).toBe(false);

  setText("seed-display", "q7zk2");
  expect(label.textContent).toBe("q7zk2");
});
