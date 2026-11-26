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
  let floorConfirmMisses: number | undefined;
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
  function bounds(): [number, number] {
    if (floorConfirmMisses !== undefined) return [floorDb, floorDb];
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
    if (quietest - lower <= step) {
      const nearCatches = bracketCatches.filter(
        (t) => t.levelDb <= quietest + step,
      ).length;
      if (nearCatches < 2 || quietest - lower > Math.ceil(step / 2)) {
        const check = Math.ceil((quietest + lower) / 2);
        return [check, check];
      }
      return [lower, lower];
    }
    return [lower + 1, quietest - 1];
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
  // Repeated slow catches can locate detection while leaving timely direction
  // unresolved. Probe louder until this side supplies a timely upper bound.
  function checkTimingFrom(lower: number) {
    timingCheckLower = lower;
    if (quietestClear - lower <= step) finishEstimate(lower);
    else if (lower >= capDb) finish({ kind: "unconfirmed" });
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
      finish({ kind: "unconfirmed" });
      return;
    }
    if (outcome === "caught") {
      bracketCatches.push({ levelDb: level, clear });
      quietest = Math.min(quietest, level);
      if (clear) quietestClear = Math.min(quietestClear, level);
    } else {
      loudestFailure = Math.max(loudestFailure, level);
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
          bracketCatches = bracketCatches.filter((c) => c.levelDb !== level);
          quietest = Math.min(...bracketCatches.map((c) => c.levelDb));
          quietestClear = Math.min(
            ...bracketCatches.filter((c) => c.clear).map((c) => c.levelDb),
          );
        }
      }
    }
    if (timingCheckLower !== undefined) {
      checkTimingFrom(outcome === "caught" && clear ? timingCheckLower : level);
    } else if (floorConfirmMisses !== undefined) {
      if (outcome === "caught") finish({ kind: "betterThanFloor" });
      else if (++floorConfirmMisses >= model.confirmingMissesCount)
        finish({ kind: "unconfirmed" });
    } else if (level === floorDb && outcome === "caught" && clear) {
      floorConfirmMisses = 0;
    } else if (
      level === floorDb &&
      outcome === "caught" &&
      trials.filter((t) => t.levelDb === floorDb && t.outcome === "caught")
        .length >= 2
    ) {
      checkTimingFrom(floorDb);
    } else if (
      quietest === floorDb &&
      level === floorDb &&
      outcome !== "caught" &&
      trials.filter((t) => t.levelDb === floorDb && t.outcome !== "caught")
        .length >= model.confirmingMissesCount
    ) {
      finish({ kind: "unconfirmed" });
    } else if (
      level === capDb &&
      !Number.isFinite(quietest) &&
      trials.filter((t) => t.levelDb === capDb).length >=
        settings.capMissesForWorseThanCapCount
    ) {
      finish({ kind: "worseThanCap" });
    } else if (Number.isFinite(quietest)) {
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
      finish({ kind: "trialLimit" });
  }
  return {
    ear,
    offer,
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
      if (!ending) finish({ kind: "trialLimit" });
    },
    remainingPresentationsLowerBound: () => (ending ? 0 : 1),
    presentations: () => [...trials],
  };
}
