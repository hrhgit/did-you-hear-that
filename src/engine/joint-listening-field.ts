import { adaptiveHearingConfig as hearing } from "../config/adaptive-hearing-config";
import { hearingMethodConfig } from "../config/hearing-method-config";
import { rhythmConfig } from "../config/rhythm-config";
import { jointListeningConfig as config } from "../config/joint-listening-config";
import type { Ear, VisitorResponse } from "./search-types";

export type JointAnswer = "clear" | "late" | "wrong" | "missed";
const answers = ["clear", "late", "wrong", "missed"] as const;
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

// Common volume, a smooth pitch component, an offset for each side, and an
// independent variance at each position. Even opposite ends of the scale share
// some information; a single ear at one pitch can still depart from the rest.
function priorCovariance(hz: number, otherHz: number, sameEar: boolean) {
  const octaves = Math.abs(Math.log2(hz / otherHz));
  return (
    config.overallSpreadDb ** 2 +
    config.pitchSpreadDb ** 2 * Math.exp(-octaves / config.pitchDecayOctaves) +
    (sameEar ? config.sideSpreadDb ** 2 : 0) +
    (sameEar && hz === otherHz ? config.privateSpreadDb ** 2 : 0)
  );
}

// Integrate on the position's own scale so the same grid resolves a wide
// opening distribution and a narrow one after several observations.
const nodes = Array.from({ length: 33 }, (_, i) => (i - 16) / 4);
const masses = nodes.map((z) => Math.exp((-z * z) / 2));
const totalMass = masses.reduce((sum, value) => sum + value, 0);
const weights = masses.map((mass) => mass / totalMass);

function likelihoods(margin: number, guessCorrect: number, guessWrong: number) {
  const heard =
    config.detectionCeiling *
    sigmoid((margin + hearing.detectionLeadDb) / hearing.responseSpreadDb);
  const directionError =
    config.clearDirectionError + config.uncertainDirectionError * (1 - heard);
  const correct = heard * (1 - directionError);
  const quick =
    config.quickFractionMin +
    config.quickFractionSpan *
      sigmoid((margin + config.quickLeadDb) / hearing.responseSpreadDb);
  const guess = (1 - heard) * guessCorrect;
  return {
    clear: correct * quick + guess * 0.5,
    late: correct * (1 - quick) + guess * 0.5,
    wrong: heard * directionError + (1 - heard) * guessWrong,
    missed: (1 - heard) * (1 - guessCorrect - guessWrong),
  };
}

export type JointListeningField = ReturnType<typeof createJointListeningField>;

/** Gaussian moment approximation for the ten levels. Each scored sound
 * conditions just its own coordinate, then propagates that change once. */
export function createJointListeningField(frequencies: readonly number[]) {
  const positions = frequencies.flatMap((hz) =>
    (["left", "right"] as const).map((ear) => ({ hz, ear })),
  );
  const means = positions.map<number>(() => config.initialCentreDb);
  const covariance = positions.map((a) =>
    positions.map((b) => priorCovariance(a.hz, b.hz, a.ear === b.ear)),
  );
  const guesses: Record<Ear, number> = {
    left: config.silentPriorPressesPerSide,
    right: config.silentPriorPressesPerSide,
  };
  let silenceWeight: number = config.silentPriorTurns;
  let revision = 0;
  const open = positions.map(() => true);
  const tested = positions.map(() => new Set<number>());

  function distribution(index: number) {
    const sd = Math.sqrt(covariance[index][index]);
    return {
      centreDb: means[index],
      sd,
      lowDb: means[index] - 1.282 * sd,
      highDb: means[index] + 1.282 * sd,
    };
  }

  function at(index: number, level: number) {
    const { centreDb, sd } = distribution(index);
    const ear = positions[index].ear;
    const correct = guesses[ear] / silenceWeight;
    const wrong = guesses[ear === "left" ? "right" : "left"] / silenceWeight;
    return nodes.map((z) =>
      likelihoods(level - centreDb - sd * z, correct, wrong),
    );
  }

  function observe(index: number, level: number, answer: JointAnswer) {
    tested[index].add(level);
    const rows = at(index, level);
    let mass = 0,
      first = 0,
      second = 0;
    for (let i = 0; i < rows.length; i++) {
      const w = weights[i] * rows[i][answer];
      mass += w;
      first += w * nodes[i];
      second += w * nodes[i] ** 2;
    }
    const meanZ = first / mass;
    const varianceZ = Math.max(0.0001, second / mass - meanZ ** 2);
    const sd = Math.sqrt(covariance[index][index]);
    const projected = covariance[index].map((value) => value / sd);
    for (let i = 0; i < positions.length; i++) {
      means[i] += projected[i] * meanZ;
      for (let j = 0; j < positions.length; j++) {
        covariance[i][j] += projected[i] * projected[j] * (varianceZ - 1);
      }
    }
    revision++;
  }

  // Expected reduction in the sum of variances of open positions. By the
  // law of total variance this needs only the four possible updated means.
  function gain(index: number, level: number) {
    const rows = at(index, level);
    let explained = 0;
    for (const answer of answers) {
      let mass = 0,
        first = 0;
      for (let i = 0; i < rows.length; i++) {
        const w = weights[i] * rows[i][answer];
        mass += w;
        first += w * nodes[i];
      }
      explained += first ** 2 / mass;
    }
    const row = covariance[index];
    let value = row.reduce((sum, cov, j) => sum + (open[j] ? cov ** 2 : 0), 0);
    // The uncertainty of a left-minus-right difference falls by the squared
    // difference of the projections. Include this when the sides start to split.
    for (let j = 0; j < positions.length; j += 2) {
      if (!open[j] && !open[j + 1]) continue;
      const differenceVariance =
        covariance[j][j] + covariance[j + 1][j + 1] - 2 * covariance[j][j + 1];
      const contrast = Math.min(
        1,
        (means[j] - means[j + 1]) ** 2 / Math.max(1, differenceVariance),
      );
      const other = index === j ? j + 1 : index === j + 1 ? j : undefined;
      const paired =
        other !== undefined &&
        tested[other].has(level) &&
        !tested[index].has(level);
      value += (paired ? 2 : 1) * contrast * (row[j] - row[j + 1]) ** 2;
    }
    const { gapBetweenTrialsMinMs, gapBetweenTrialsMaxMs, responseWindowMs } =
      hearingMethodConfig;
    const gap = (gapBetweenTrialsMaxMs + gapBetweenTrialsMinMs) / 2;
    const expectedMs = rows.reduce(
      (sum, p, i) =>
        sum +
        weights[i] *
          ((p.clear + p.wrong) * rhythmConfig.perfectWithinMs +
            p.late * rhythmConfig.greatWithinMs +
            p.missed * responseWindowMs),
      gap,
    );
    return (explained * value) / (covariance[index][index] * expectedMs);
  }
  return {
    index(hz: number, ear: Ear) {
      const index = positions.findIndex((p) => p.hz === hz && p.ear === ear);
      if (index < 0) throw new RangeError("Unknown pitch or side.");
      return index;
    },
    revision: () => revision,
    distribution,
    gain,
    observe,
    close(index: number) {
      open[index] = false;
      revision++;
    },
    silence(response: VisitorResponse) {
      silenceWeight++;
      if (response !== "none") guesses[response]++;
      revision++;
    },
  };
}
