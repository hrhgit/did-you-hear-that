import type { WingWords } from "../copy/result-lines";
import type { VisitEarResult } from "./result-page-types";

/** Labels use the floor of the recorded visit, including when a saved visit is reopened. */
export function resultWingWords(
  result: VisitEarResult,
  floorDb: number,
): WingWords {
  return {
    state: result.state,
    thresholdDb: result.state === "found" ? result.thresholdDb : null,
    ...(result.state === "betterThanFloor" ? { caughtFloorDb: floorDb } : {}),
    reasons: result.state === "unreliable" ? result.reasons : [],
  };
}
