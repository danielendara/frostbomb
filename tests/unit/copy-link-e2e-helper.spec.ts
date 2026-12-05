import { describe, expect, it } from "vitest";
import { announcerIncludesHeard, announcerPollIncludes } from "../e2e-helpers";

describe("announcerIncludesHeard", () => {
  it("still reads the live region in legacy mode", () => {
    expect(announcerIncludesHeard([], 0, "Link copied", "Link copied")).toBe(true);
  });
  it("ignores stale live-region text when only spy-heard lines count", () => {
    expect(announcerIncludesHeard([], 0, "Link copied", "Link copied", true)).toBe(false);
    expect(announcerIncludesHeard(["Link copied"], 0, "Link copied", null, true)).toBe(true);
  });

  it("requires a new heard line after the spy baseline", () => {
    const heard = ["Regrowing", "Link copied"];
    expect(announcerIncludesHeard(heard, 2, "Link copied", null, true)).toBe(false);
    expect(announcerIncludesHeard(heard, 1, "Link copied", null, true)).toBe(true);
  });
});

describe("announcerPollIncludes", () => {
  it("applies a nonzero heardSince baseline once through the poll wrapper", () => {
    const heard = ["Regrowing", "Link copied for seed abcde", "Loaded seed"];
    expect(announcerPollIncludes(heard, 1, "Link copied", null, true)).toBe(true);
    expect(announcerPollIncludes(heard, 2, "Link copied", null, true)).toBe(false);
  });
});