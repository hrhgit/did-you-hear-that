import { describe, expect, it } from "vitest";
import { createEasyTurnPacer } from "./easy-turn-pacer";

const miss = { kind: "counted", sound: true, caught: false } as const;
const catchTurn = { kind: "counted", sound: true, caught: true } as const;
const silent = { kind: "counted", sound: false, caught: false } as const;

describe("createEasyTurnPacer", () => {
  it("wants an easy turn after three of the last four sounds are missed", () => {
    const pacer = createEasyTurnPacer();
    for (const turn of [
      catchTurn,
      catchTurn,
      catchTurn,
      catchTurn,
      miss,
      miss,
    ]) {
      pacer.note(turn);
    }
    expect(pacer.wantsEasyTurn()).toBe(false);
    pacer.note(miss);
    // 3 of the last 4 sounds missed, and 1 of 8 turns is below 0.15.
    expect(pacer.wantsEasyTurn()).toBe(true);
  });

  it("does not count silent turns as misses", () => {
    const pacer = createEasyTurnPacer();
    for (const turn of [
      catchTurn,
      catchTurn,
      catchTurn,
      silent,
      silent,
      miss,
      miss,
    ]) {
      pacer.note(turn);
    }
    expect(pacer.wantsEasyTurn()).toBe(false);
  });

  it("keeps easy turns apart and under 15% of the turns", () => {
    const pacer = createEasyTurnPacer();
    for (const turn of [catchTurn, catchTurn, catchTurn, miss, miss, miss]) {
      pacer.note(turn);
    }
    expect(pacer.wantsEasyTurn()).toBe(true);
    pacer.note({ kind: "easy" });
    for (const turn of [catchTurn, miss, miss, miss]) {
      pacer.note(turn);
    }
    // 4 turns since easy (< 5) and 2 of 12 > 0.15.
    expect(pacer.wantsEasyTurn()).toBe(false);
    pacer.note(miss);
    // 5 turns since easy, but 2 of 13 turns (12 + 1) is above 0.15.
    expect(pacer.wantsEasyTurn()).toBe(false);
    pacer.note(miss);
    // 1 + 1 easy of 13 + 1 turns is below 0.15, and 6 turns have passed since the last easy turn.
    expect(pacer.wantsEasyTurn()).toBe(true);
  });

  it("never has an easy turn at the start", () => {
    const pacer = createEasyTurnPacer();
    pacer.note(miss);
    pacer.note(miss);
    pacer.note(miss);
    // One easy turn of four would be a quarter.
    expect(pacer.wantsEasyTurn()).toBe(false);
  });
});
