import { describe, expect, it } from "vitest";
import { hearingMethodConfig } from "../config/hearing-method-config";
import { createSeededRandom } from "../config/seeded-random";
import { createJointListeningField } from "./joint-listening-field";
import type { RoomResult, SearchStep } from "./search-types";
import { createThresholdSearch } from "./threshold-search";

/**
 * Plays one joint-v1 room: every sound is caught on its side until the first no-sound trial,
 * which is answered "left"; later no-sound trials go unanswered. The room is cut off after
 * `trials` trials if it has not finished by then.
 */
function jointRoomWithOneStrayPress(seed: number, trials = 14): RoomResult {
  const search = createThresholdSearch({
    settings: hearingMethodConfig,
    random: createSeededRandom(seed),
    method: "joint-v1",
    joint: { field: createJointListeningField([1000]), frequencyHz: 1000 },
  });
  let pressed = false;
  let step: SearchStep = search.current();
  for (let n = 0; n < trials && step.kind === "trial"; n += 1) {
    const { trial } = step;
    if (trial.kind === "sound") {
      step = search.respond(trial.ear);
    } else {
      step = search.respond(pressed ? "none" : "left");
      pressed = true;
    }
  }
  if (step.kind === "trial") step = search.cutOff();
  if (step.kind !== "finished") throw new Error("The room did not finish.");
  return step.result;
}

describe("the false alarm rule in a joint-v1 room", () => {
  it("leaves the ears to the visit-wide rule when one stray press puts the room's own rate over the limit", () => {
    // Find a seed whose room has a no-sound trial in its first 14, so the press lands.
    const result = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
      .map((seed) => jointRoomWithOneStrayPress(seed))
      .find((r) => r.falseAlarmRateAboveLimit);
    expect(result, "a room whose own rate is above the limit").toBeDefined();
    if (result === undefined) return;
    expect(result.falseAlarmCount).toBe(1);
    for (const ear of ["left", "right"] as const) {
      const side = result[ear];
      if (side.state === "unreliable") {
        expect(side.reasons).not.toContain("falseAlarmRate");
      }
    }
  });
});
