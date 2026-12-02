import { describe, expect, it } from "vitest";
import { pairSides } from "./pair-sides";

const found = (thresholdDb: number) =>
  Object.freeze({
    state: "found" as const,
    thresholdDb,
    lowDb: thresholdDb - 3,
    highDb: thresholdDb + 3,
    presentationCount: 6,
    catchCount: 3,
    wrongSideCount: 0,
    missCount: 3,
  });

describe("pairSides", () => {
  it("keeps the given share of a difference the answers allow to shrink", () => {
    const { left, right } = pairSides(
      found(-30),
      found(-10),
      {
        left: { lowerDb: -40, upperDb: 0 },
        right: { lowerDb: -40, upperDb: 0 },
      },
      0.5,
    );
    expect(left.thresholdDb).toBe(-25);
    expect(right.thresholdDb).toBe(-15);
  });

  it("holds each side inside what its own answers allow", () => {
    const { left, right } = pairSides(
      found(-30),
      found(-10),
      {
        left: { lowerDb: -32, upperDb: -28 },
        right: { lowerDb: -12, upperDb: -8 },
      },
      0,
    );
    expect(left.thresholdDb).toBe(-28);
    expect(right.thresholdDb).toBe(-12);
    expect(left.lowDb).toBeLessThanOrEqual(left.thresholdDb);
    expect(right.highDb).toBeGreaterThanOrEqual(right.thresholdDb);
  });
});
