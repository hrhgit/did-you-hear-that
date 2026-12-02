import type { EarResult } from "./search-types";

type Found = Extract<EarResult, { readonly state: "found" }>;

export interface SideRange {
  readonly lowerDb: number;
  readonly upperDb: number;
}

const round = (x: number): number => Math.round(10 * x) / 10;
const clamp = (x: number, { lowerDb, upperDb }: SideRange): number =>
  Math.max(lowerDb, Math.min(upperDb, x));

/**
 * Draws the two found levels of one pitch toward each other, keeping `keptFraction` of their
 * difference, and holds each side inside the levels its own answers allow (owner, 2026-12-01).
 * A difference the answers cannot explain away is kept; one that noise alone made shrinks.
 */
export function pairSides(
  left: Found,
  right: Found,
  ranges: { readonly left: SideRange; readonly right: SideRange },
  keptFraction: number,
): { readonly left: Found; readonly right: Found } {
  const middle = (left.thresholdDb + right.thresholdDb) / 2;
  const half = ((right.thresholdDb - left.thresholdDb) * keptFraction) / 2;
  const moved = (side: Found, target: number, range: SideRange): Found => {
    const thresholdDb = round(clamp(target, range));
    return Object.freeze({
      ...side,
      thresholdDb,
      ...(side.lowDb === undefined
        ? {}
        : { lowDb: Math.min(side.lowDb, thresholdDb) }),
      ...(side.highDb === undefined
        ? {}
        : { highDb: Math.max(side.highDb, thresholdDb) }),
    });
  };
  return {
    left: moved(left, middle - half, ranges.left),
    right: moved(right, middle + half, ranges.right),
  };
}
