import { adaptiveHearingConfig as model } from "../config/adaptive-hearing-config";
import type { EarEnding, EarSearch, Presentation } from "./ear-search";
import type { JointListeningField } from "./joint-listening-field";
import type {
  CatchGrade,
  Direction,
  Ear,
  SearchEvidence,
  SoundOutcome,
  ThresholdSearchSettings,
} from "./search-types";

export interface JointProbe {
  readonly ear: Ear;
  readonly levelDb: number;
  readonly gain: number;
}
export interface JointEarSearch extends EarSearch {
  offer(): JointProbe;
  /** The threshold levels this side's own answers allow. Has no effect. */
  evidenceRange(): { readonly lowerDb: number; readonly upperDb: number };
  recordAt(
    levelDb: number,
    outcome: SoundOutcome,
    grade?: CatchGrade,
    evidence?: SearchEvidence,
  ): void;
}

/** The field suggests a sound; the position's own responses decide which
 * levels are still worth testing and whether a result can be reported. */
export function createJointEarSearch(
  ear: Ear,
  settings: ThresholdSearchSettings,
  field: JointListeningField,
  hz: number,
): JointEarSearch {
  const {
    floorDb,
    capRelativeToAnchorDb: capDb,
    upwardStepDb: step,
  } = settings;
  const index = field.index(hz, ear);
  const trials: Presentation[] = [];
  let ending: EarEnding | undefined;
  let quietCheck:
    | { levelDb: number; clear: boolean; since: number; misses: number }
    | undefined;
  let timingCheckLower: number | undefined;
  let quietest = Infinity,
    quietestClear = Infinity;
  // These catches guide the next bracket. The field and the raw history keep
  // every observation, including a catch that later fails its direct rechecks.
  let bracketCatches: { levelDb: number; clear: boolean }[] = [];
  let loudestFailure = -Infinity;
  let cached: JointProbe | undefined,
    revision = -1;
  const direction = (db: number): Direction => {
    const last = trials.at(-1);
    if (!last) return "first";
    if (last.levelDb === db) return "repeat";
    return db < last.levelDb ? "descending" : "ascending";
  };
  const finish = (result: EarEnding) => {
    ending = Object.freeze(result);
    field.close(index);
  };
  const missesBelow = () =>
    trials.filter((t) => t.outcome !== "caught" && t.levelDb < quietest);
  function removeBracketCatchesAt(level: number) {
    bracketCatches = bracketCatches.filter((c) => c.levelDb !== level);
    quietest = Math.min(...bracketCatches.map((c) => c.levelDb));
    quietestClear = Math.min(
      ...bracketCatches.filter((c) => c.clear).map((c) => c.levelDb),
    );
  }
  function middleOf(lower: number, upper: number): [number, number] {
    const middle = Math.ceil((lower + upper) / 2);
    const halfWidth = Math.floor((upper - lower) / 4);
    return [
      Math.max(lower + 1, middle - halfWidth),
      Math.min(upper - 1, middle + halfWidth),
    ];
  }
  function bounds(): [number, number] {
    if (quietCheck !== undefined) {
      const { levelDb, since, clear } = quietCheck;
      const { centreDb, highDb } = field.distribution(index);
      const upper = Number.isFinite(quietest)
        ? quietest
        : Math.min(capDb, Math.max(levelDb + step, Math.ceil(centreDb)));
      const lower = Math.max(
        levelDb,
        ...trials
          .slice(since)
          .filter((t) => t.outcome !== "caught" && t.levelDb < upper)
          .map((t) => t.levelDb),
      );
      // The estimated range can already be below the playable range. Then
      // another catch at the floor is the evidence that can settle this side.
      if (clear && lower === floorDb && highDb <= floorDb)
        return [floorDb, floorDb];
      if (upper - lower > 1) return middleOf(lower, upper);
      // No level remains between the edges. Recheck the lower edge, which
      // can also directly confirm a catch at the floor.
      return [lower, lower];
    }
    if (timingCheckLower !== undefined) {
      if (Number.isFinite(quietestClear)) {
        return [timingCheckLower + 1, quietestClear - 1];
      }
      const louder = Math.min(capDb, timingCheckLower + step);
      return [louder, louder];
    }
    if (!trials.length) return [floorDb, settings.startingLevelDb];
    if (!Number.isFinite(quietest))
      return [Math.min(capDb, loudestFailure + step), capDb];
    const missed = missesBelow();
    if (!missed.length)
      return [floorDb, Math.max(floorDb, quietest - model.minDropDb)];
    const lower = Math.max(...missed.map((t) => t.levelDb));
    if (quietest - lower > 1) return middleOf(lower, quietest);
    const nearCatches = bracketCatches.filter(
      (t) => t.levelDb <= quietest + step,
    ).length;
    const check = nearCatches < 2 ? quietest : lower;
    return [check, check];
  }
  function offer(): JointProbe {
    if (ending) throw new Error("This side has finished.");
    if (cached && revision === field.revision()) return cached;
    const [low, high] = bounds();
    let best = low,
      gain = -Infinity;
    for (let db = low; db <= high; db++) {
      const value = field.gain(index, db);
      if (value > gain) {
        best = db;
        gain = value;
      }
    }
    revision = field.revision();
    cached = { ear, levelDb: best, gain };
    return cached;
  }
  function finishEstimate(timingLower?: number) {
    const { centreDb, lowDb, highDb } = field.distribution(index);
    const round = (x: number) => Math.round(10 * x) / 10;
    // Repeated timely catches and failures give this position a local bracket.
    // Project a shared estimate back to that bracket if the other pitches pull
    // it away. Late-only catches locate detection, not the timely crossing.
    const lowerMiss = Math.max(...missesBelow().map((t) => t.levelDb));
    const timelyBracket =
      quietestClear === quietest && Number.isFinite(lowerMiss);
    const lower = timingLower ?? (timelyBracket ? lowerMiss : floorDb);
    const upper =
      timelyBracket || timingLower !== undefined
        ? quietestClear
        : Math.min(capDb, quietestClear + model.estimateAboveClearMaxDb);
    const thresholdDb = round(Math.max(lower, Math.min(upper, centreDb)));
    finish({
      kind: "found",
      thresholdDb,
      lowDb: round(Math.min(lowDb, thresholdDb)),
      highDb: round(Math.max(highDb, thresholdDb)),
    });
  }
  // The owner, 2026-12-01: the counting is held to 3 minutes and a side still open when time or
  // its trial limit runs out gets the field's best guess instead of "not settled". The guess is
  // kept inside what this side's own answers allow: no quieter than a miss below its quietest
  // catch, no louder than that catch; with no catch, louder than every miss.
  /** The levels this side's own answers allow for its threshold (see `estimateWhereStopped`). */
  function evidenceRange(): { lowerDb: number; upperDb: number } {
    let lower = timingCheckLower ?? floorDb;
    let upper = capDb;
    if (Number.isFinite(quietest)) {
      upper = Number.isFinite(quietestClear)
        ? Math.min(capDb, quietestClear + model.estimateAboveClearMaxDb)
        : quietest;
      const missed = missesBelow();
      if (missed.length)
        lower = Math.max(lower, ...missed.map((t) => t.levelDb));
    } else if (Number.isFinite(loudestFailure)) {
      lower = Math.min(capDb, loudestFailure + 1);
    }
    return { lowerDb: Math.min(lower, upper), upperDb: upper };
  }
  function estimateWhereStopped() {
    const { centreDb, lowDb, highDb } = field.distribution(index);
    const round = (x: number) => Math.round(10 * x) / 10;
    if (!Number.isFinite(quietest) && loudestFailure >= capDb) {
      finish({ kind: "worseThanCap" });
      return;
    }
    const { lowerDb: lower, upperDb: upper } = evidenceRange();
    const thresholdDb = round(Math.max(lower, Math.min(upper, centreDb)));
    if (thresholdDb <= floorDb && Number.isFinite(quietest)) {
      finish({ kind: "betterThanFloor" });
      return;
    }
    finish({
      kind: "found",
      thresholdDb,
      lowDb: round(Math.max(floorDb, Math.min(lowDb, thresholdDb))),
      highDb: round(Math.min(capDb, Math.max(highDb, thresholdDb))),
    });
  }
  // Repeated slow catches can locate detection while leaving timely direction
  // unresolved. Probe louder until this side supplies a timely upper bound.
  function checkTimingFrom(lower: number) {
    timingCheckLower = lower;
    if (quietestClear - lower <= step) finishEstimate(lower);
    else if (lower >= capDb) estimateWhereStopped();
  }
  function addBracketCatch(levelDb: number, clear: boolean) {
    bracketCatches.push({ levelDb, clear });
    quietest = Math.min(quietest, levelDb);
    if (clear) quietestClear = Math.min(quietestClear, levelDb);
  }
  function considerCatch(level: number, clear: boolean) {
    if (quietCheck?.levelDb === level) {
      const first = quietCheck;
      quietCheck = undefined;
      if (level === floorDb) {
        if (clear || first.clear) finish({ kind: "betterThanFloor" });
        else timingCheckLower = floorDb;
        return;
      }
      addBracketCatch(level, first.clear);
    } else if (
      quietCheck === undefined &&
      (level === floorDb ||
        (level < quietest &&
          (level < loudestFailure ||
            (Number.isFinite(quietest) && quietest - level > step))))
    ) {
      // Shift the next probes into the gap while leaving this lone catch out
      // of the local result until there is evidence near it.
      quietCheck = { levelDb: level, clear, since: trials.length, misses: 0 };
      return;
    }
    addBracketCatch(level, clear);
    if (
      quietCheck !== undefined &&
      quietCheck.levelDb > floorDb &&
      level - quietCheck.levelDb <= step
    ) {
      quietCheck = undefined;
    }
  }
  function recordAt(
    level: number,
    outcome: SoundOutcome,
    grade?: CatchGrade,
    evidence?: SearchEvidence,
  ) {
    if (ending) throw new Error("This side has finished.");
    const clear =
      evidence?.baselineMs !== undefined && evidence.netAnswerMs !== undefined
        ? evidence.netAnswerMs <= evidence.baselineMs + model.slowExtraMs / 2
        : grade !== "good";
    const presentation = {
      levelDb: level,
      direction: direction(level),
      outcome,
    };
    trials.push(presentation);
    const played = evidence?.playedLevelDb ?? level;
    if (played === level) {
      field.observe(
        index,
        played,
        outcome === "caught"
          ? clear
            ? "clear"
            : "late"
          : outcome === "wrongSide"
            ? "wrong"
            : "missed",
      );
    } else {
      // Other positions must never inherit evidence from a misplayed sound.
      estimateWhereStopped();
      return;
    }
    if (outcome === "caught") {
      if (timingCheckLower === undefined) considerCatch(level, clear);
      else addBracketCatch(level, clear);
    } else {
      loudestFailure = Math.max(loudestFailure, level);
      if (quietCheck !== undefined && level >= quietCheck.levelDb) {
        if (++quietCheck.misses >= model.confirmingMissesCount)
          quietCheck = undefined;
      }
      if (
        level === quietest &&
        level > floorDb &&
        bracketCatches.filter((c) => c.levelDb === level).length === 1
      ) {
        let rechecks = 0;
        for (let i = trials.length - 1; i >= 0; i--) {
          const t = trials[i];
          if (t.levelDb !== level) continue;
          if (t.outcome === "caught") break;
          rechecks++;
        }
        if (rechecks >= model.confirmingMissesCount) {
          removeBracketCatchesAt(level);
        }
      }
    }
    if (!ending && timingCheckLower !== undefined) {
      checkTimingFrom(outcome === "caught" && clear ? timingCheckLower : level);
    } else if (
      !ending &&
      quietCheck === undefined &&
      level === capDb &&
      !Number.isFinite(quietest) &&
      trials.filter((t) => t.levelDb === capDb).length >=
        settings.capMissesForWorseThanCapCount
    ) {
      finish({ kind: "worseThanCap" });
    } else if (
      !ending &&
      quietCheck === undefined &&
      Number.isFinite(quietest)
    ) {
      const nearby = missesBelow().filter((t) => t.levelDb >= quietest - step);
      const localCatches = bracketCatches.filter(
        (t) => t.levelDb <= quietest + step,
      );
      const corroborated =
        nearby.some(
          (t) =>
            t.outcome === "missed" &&
            quietest - t.levelDb <= Math.ceil(step / 2),
        ) &&
        localCatches.length >= 2 &&
        Math.abs(field.distribution(index).centreDb - quietest) <= step;
      if (
        localCatches.length >= 2 &&
        (nearby.length >= model.confirmingMissesCount || corroborated)
      ) {
        if (Number.isFinite(quietestClear)) finishEstimate();
        else checkTimingFrom(quietest);
      }
    }
    if (!ending && trials.length >= settings.trialLimitPerEarPerRoomCount)
      estimateWhereStopped();
  }
  return {
    ear,
    offer,
    evidenceRange,
    recordAt,
    record(outcome, grade, evidence) {
      recordAt(offer().levelDb, outcome, grade, evidence);
    },
    next() {
      const db = offer().levelDb;
      return { levelDb: db, direction: direction(db) };
    },
    isSearching: () => !ending,
    ending: () => ending,
    cutOff() {
      if (!ending) estimateWhereStopped();
    },
    remainingPresentationsLowerBound: () => (ending ? 0 : 1),
    presentations: () => [...trials],
  };
}
