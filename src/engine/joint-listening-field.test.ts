import { describe, it, expect } from "vitest";
import { hearingMethodConfig } from "../config/hearing-method-config";
import { createJointListeningField } from "./joint-listening-field";
import { createJointEarSearch } from "./joint-ear-search";

const pitches = [500, 1000, 2000, 4000, 8000];
const fieldOf = () => createJointListeningField(pitches);

describe("joint listening", () => {
  it("a response at 500 Hz moves all ten ranges, with room for a local difference", () => {
    const field = fieldOf();
    const near = field.index(500, "right");
    const far = field.index(8000, "right");
    const before = field.distribution(far);
    field.observe(field.index(500, "left"), -32, "clear");
    for (const hz of pitches)
      for (const side of ["left", "right"] as const) {
        const after = field.distribution(field.index(hz, side));
        expect(after.centreDb).toBeLessThan(before.centreDb);
        expect(after.sd).toBeLessThan(before.sd);
      }
    expect(field.distribution(near).centreDb).toBeLessThan(
      field.distribution(far).centreDb,
    );
    const revision = field.revision();
    const scan = () =>
      pitches.map((hz) => field.gain(field.index(hz, "left"), -25));
    expect(scan()).toEqual(scan());
    expect(field.revision()).toBe(revision);
  });

  it("accounts separately for a wrong direction, a timeout and a tendency to guess one side", () => {
    function after(answer: "wrong" | "missed", guesses: boolean) {
      const field = fieldOf();
      for (let n = 0; n < 5; n++) field.silence(guesses ? "right" : "none");
      const index = field.index(500, "left");
      field.observe(index, -25, answer);
      return field.distribution(index).centreDb;
    }
    expect(after("wrong", false)).toBeLessThan(after("missed", false));
    expect(after("wrong", true)).not.toBeCloseTo(after("wrong", false));
  });

  it("asks for its own second floor catch after other positions have already caught the floor", () => {
    const field = fieldOf();
    for (const hz of pitches.slice(0, 4))
      field.observe(field.index(hz, "left"), -40, "clear");
    const ear = createJointEarSearch(
      "right",
      { ...hearingMethodConfig, floorDb: -40 },
      field,
      8000,
    );
    while (ear.offer().levelDb > -40) {
      ear.record("caught", "perfect");
    }
    ear.record("caught", "perfect");
    expect(ear.ending()).toBeUndefined();
    expect(ear.offer().levelDb).toBe(-40);
    ear.record("wrongSide");
    expect(ear.offer().levelDb).toBe(-40);
    ear.record("caught", "good");
    expect(ear.ending()?.kind).toBe("betterThanFloor");
  });

  it("reopens the bracket after an isolated quiet catch fails two direct rechecks", () => {
    const ear = createJointEarSearch(
      "left",
      { ...hearingMethodConfig, floorDb: -40 },
      fieldOf(),
      500,
    );
    for (const [db, outcome] of [
      [-22, "caught"],
      [-34, "caught"],
      [-36, "missed"],
      [-35, "missed"],
      [-34, "missed"],
      [-34, "wrongSide"],
    ] as const) {
      ear.recordAt(db, outcome, "perfect");
    }
    expect(ear.offer().levelDb).toBeGreaterThan(-34);
    expect(ear.presentations().map((t) => t.direction)).toEqual([
      "first",
      "descending",
      "descending",
      "ascending",
      "ascending",
      "repeat",
    ]);
  });

  it.each(["great", "good"] as const)(
    "checks the middle between one %s floor catch and an earlier louder catch",
    (floorGrade) => {
      const ear = createJointEarSearch(
        "left",
        { ...hearingMethodConfig, floorDb: -40 },
        fieldOf(),
        8000,
      );
      ear.recordAt(-25, "caught", "great");
      ear.recordAt(-33, "caught", "perfect");
      ear.recordAt(-37, "caught", "perfect");
      ear.recordAt(-40, "caught", floorGrade);
      expect(ear.ending()).toBeUndefined();
      expect(ear.next().levelDb).toBe(-38);
      ear.record("missed");
      expect(ear.next().levelDb).toBe(-38);
      ear.record("wrongSide");
      expect(ear.next().levelDb).toBe(-37);
      ear.record("caught", "perfect");
      expect(ear.ending()).toMatchObject({ kind: "found" });
      const ending = ear.ending();
      if (ending?.kind === "found") {
        expect(ending.thresholdDb).toBeGreaterThanOrEqual(-38);
        expect(ending.thresholdDb).toBeLessThanOrEqual(-37);
      }
      expect(ear.presentations().find((t) => t.levelDb === -40)?.outcome).toBe(
        "caught",
      );
    },
  );

  it("uses the middle of a wider gap after a surprising low catch", () => {
    const ear = createJointEarSearch(
      "left",
      { ...hearingMethodConfig, floorDb: -40 },
      fieldOf(),
      500,
    );
    ear.recordAt(-22, "caught", "perfect");
    ear.recordAt(-36, "caught", "perfect");
    expect(ear.ending()).toBeUndefined();
    expect(ear.next().levelDb).toBeGreaterThanOrEqual(-32);
    expect(ear.next().levelDb).toBeLessThanOrEqual(-26);
  });

  it("narrows successful quiet checks towards the actual floor", () => {
    const ear = createJointEarSearch(
      "left",
      { ...hearingMethodConfig, floorDb: -40 },
      fieldOf(),
      8000,
    );
    ear.recordAt(-37, "caught", "perfect");
    ear.recordAt(-40, "caught", "perfect");
    for (const levelDb of [-38, -40]) {
      expect(ear.ending()).toBeUndefined();
      expect(ear.next().levelDb).toBe(levelDb);
      ear.record("caught", "perfect");
    }
    expect(ear.ending()?.kind).toBe("betterThanFloor");
  });

  it("checks a louder sound locally after repeated late floor catches", () => {
    for (const timelyAtCap of [true, false]) {
      const field = fieldOf();
      field.observe(field.index(8000, "right"), -10, "missed");
      const ear = createJointEarSearch(
        "left",
        { ...hearingMethodConfig, floorDb: -40, capRelativeToAnchorDb: -30 },
        field,
        500,
      );
      ear.recordAt(-40, "caught", "good");
      ear.recordAt(-40, "caught", "good");
      expect(ear.next().levelDb).toBe(-35);
      ear.record("caught", "good");
      expect(ear.next().levelDb).toBe(-30);
      ear.record("caught", timelyAtCap ? "perfect" : "good");
      const ending = ear.ending();
      if (timelyAtCap) {
        expect(ending?.kind).toBe("found");
        if (ending?.kind === "found") {
          expect(ending.thresholdDb).toBeGreaterThanOrEqual(-35);
          expect(ending.thresholdDb).toBeLessThanOrEqual(-30);
        }
      } else {
        // Only late catches up to the cap: the side ends with an estimate within its range
        // (owner, 2026-12-01: a plausible level instead of "not settled").
        expect(ending?.kind).toBe("found");
        if (ending?.kind === "found") {
          expect(ending.thresholdDb).toBeGreaterThanOrEqual(-40);
          expect(ending.thresholdDb).toBeLessThanOrEqual(-30);
        }
      }
    }
  });

  it("keeps a misplayed sound out of other positions' estimates", () => {
    const field = fieldOf();
    const before = field.distribution(field.index(8000, "right"));
    const ear = createJointEarSearch("left", hearingMethodConfig, field, 500);
    ear.recordAt(-30, "caught", "perfect", { playedLevelDb: -20 });
    expect(field.distribution(field.index(8000, "right"))).toEqual(before);
    // The side ends with an estimate from what was observed before, never from the misplayed sound.
    expect(ear.ending()?.kind).toBe("found");
  });

  it("gives an estimate within the side's own evidence when cut off", () => {
    const field = fieldOf();
    const ear = createJointEarSearch(
      "left",
      { ...hearingMethodConfig, floorDb: -60, capRelativeToAnchorDb: 0 },
      field,
      500,
    );
    ear.recordAt(-20, "caught", "perfect");
    ear.recordAt(-40, "missed");
    ear.cutOff();
    const ending = ear.ending();
    expect(ending?.kind).toBe("found");
    if (ending?.kind === "found") {
      expect(ending.thresholdDb).toBeGreaterThanOrEqual(-40);
      expect(ending.thresholdDb).toBeLessThanOrEqual(-17.5);
    }
  });

  it("ends a side that missed at its cap as worse than the cap when cut off", () => {
    const field = fieldOf();
    const ear = createJointEarSearch(
      "left",
      { ...hearingMethodConfig, floorDb: -60, capRelativeToAnchorDb: 0 },
      field,
      500,
    );
    ear.recordAt(0, "missed");
    ear.cutOff();
    expect(ear.ending()?.kind).toBe("worseThanCap");
  });
});
