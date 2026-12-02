// The export uses dB relative to the visit's calibration anchor.
export const listener = {
  listenerSeed: 20261201,
  pageSeed: 20261202,
  archiveSeed: 20261203,
  levelReference: 'dB relative to the calibration anchor',
  thresholds: [
    { id: 'cellar', creature: 'Thump', frequencyHz: 500, left: -39, right: -35 },
    { id: 'corridor', creature: 'Murmur', frequencyHz: 1000, left: -39, right: -35 },
    { id: 'nursery', creature: 'Tink', frequencyHz: 2000, left: -35, right: -39 },
    { id: 'stairs', creature: 'Scritch', frequencyHz: 4000, left: -39, right: -35 },
    { id: 'attic', creature: 'Squeak', frequencyHz: 8000, left: -35, right: -40 },
  ],
  rule: {
    hearingCurveWidthDb: 1.8,
    reactionMs: [300, 700],
    lateReactionMs: [1050, 1300],
    lateChance: 0.07,
    silentPressChance: 0.06,
    silentPressCap: 1,
  },
};

export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

export function createListener() {
  const random = seededRandom(listener.listenerSeed);
  const rule = listener.rule;
  const uniform = ([min, max]) => Math.round(min + (max - min) * random());
  let silentPresses = 0;
  return trial => {
    if (trial.kind === 'noSound') {
      if (random() >= rule.silentPressChance || silentPresses >= rule.silentPressCap) return null;
      silentPresses++;
      return { side: random() < 0.5 ? 'left' : 'right', delay: uniform(rule.reactionMs) };
    }
    if (trial.practice) return { side: trial.ear, delay: uniform(rule.reactionMs) };

    const threshold = listener.thresholds[trial.roomIndex][trial.ear];
    const probability = 1 / (1 + Math.exp((threshold - trial.levelDb) / rule.hearingCurveWidthDb));
    if (random() >= probability) return null;
    const late = random() < rule.lateChance;
    return { side: trial.ear, delay: uniform(late ? rule.lateReactionMs : rule.reactionMs) };
  };
}
