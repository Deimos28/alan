import { describe, it, expect } from "vitest";
import { ciede2000, distance, mostDistinctPair } from "./colourDistance";

// ---------------------------------------------------------------------------
// ciede2000 — raw formula vs reference values
//
// Numbers below cross-check against the publicly-documented CIEDE2000 test
// vectors in Sharma/Wu/Dalal 2005, Table 1 (the canonical reference for any
// implementation). Tolerance 0.01 is tighter than the 0.2 allowed by CIE.
// ---------------------------------------------------------------------------

describe("ciede2000", () => {
  it("returns 0 for identical colours", () => {
    expect(ciede2000(50, 2.6772, -79.7751, 50, 2.6772, -79.7751)).toBeCloseTo(0, 10);
  });

  it("reference: Lab(50, 2.6772, -79.7751) vs Lab(50, 0, -82.7485) ≈ 2.0425", () => {
    expect(ciede2000(50, 2.6772, -79.7751, 50, 0, -82.7485)).toBeCloseTo(2.0425, 2);
  });

  it("reference: Lab(50, -1.3802, -84.2814) vs Lab(50, 0, -82.7485) ≈ 1.0000", () => {
    expect(ciede2000(50, -1.3802, -84.2814, 50, 0, -82.7485)).toBeCloseTo(1.0, 2);
  });

  it("reference: Lab(50, 2.5, 0) vs Lab(73, 25, -18) ≈ 27.1492", () => {
    expect(ciede2000(50, 2.5, 0, 73, 25, -18)).toBeCloseTo(27.1492, 2);
  });

  it("is symmetric: ΔE(a,b) === ΔE(b,a)", () => {
    const d1 = ciede2000(30, 20, -5, 70, -10, 40);
    const d2 = ciede2000(70, -10, 40, 30, 20, -5);
    expect(d1).toBeCloseTo(d2, 10);
  });
});

// ---------------------------------------------------------------------------
// distance — palette lookup table
// ---------------------------------------------------------------------------

describe("distance (palette lookup)", () => {
  it("returns 0 for a token compared with itself", () => {
    expect(distance("red", "red")).toBe(0);
    expect(distance("slate", "slate")).toBe(0);
  });

  it("is symmetric across all pairs", () => {
    const toks = ["slate", "red", "blue", "green", "yellow", "white"] as const;
    for (const a of toks) {
      for (const b of toks) {
        expect(distance(a, b)).toBeCloseTo(distance(b, a), 10);
      }
    }
  });

  it("red vs green is a larger distance than red vs orange", () => {
    // Adjacent hues should be closer than opposed ones.
    expect(distance("red", "green")).toBeGreaterThan(distance("red", "orange"));
  });

  it("white vs slate is a substantial distance (different lightness)", () => {
    expect(distance("white", "slate")).toBeGreaterThan(20);
  });
});

// ---------------------------------------------------------------------------
// mostDistinctPair
// ---------------------------------------------------------------------------

describe("mostDistinctPair", () => {
  it("returns the same token twice when given a single colour", () => {
    expect(mostDistinctPair(["red"])).toEqual(["red", "red"]);
  });

  it("returns the two inputs for a two-element set", () => {
    const pair = mostDistinctPair(["red", "blue"]);
    expect(new Set(pair)).toEqual(new Set(["red", "blue"]));
  });

  it("deduplicates before pairing", () => {
    expect(mostDistinctPair(["red", "red", "red"])).toEqual(["red", "red"]);
  });

  it("order within the returned pair is deterministic (ascending by name)", () => {
    // Red and blue — alphabetical order is (blue, red).
    expect(mostDistinctPair(["red", "blue"])).toEqual(["blue", "red"]);
    expect(mostDistinctPair(["blue", "red"])).toEqual(["blue", "red"]);
  });

  it("picks the most distinct among three — white is far from both greens", () => {
    // white/green/lime: white ↔ (green|lime) is far; green ↔ lime is close.
    // So the picked pair must include white.
    const pair = mostDistinctPair(["white", "green", "lime"]);
    expect(pair.includes("white")).toBe(true);
  });

  it("handles an empty input without throwing", () => {
    expect(() => mostDistinctPair([])).not.toThrow();
  });
});
