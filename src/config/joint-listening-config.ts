/** Starting assumptions for joint-v1, in game-relative dB. The four independent
 * variations add in variance; the private variation permits a local exception. */
export const jointListeningConfig = Object.freeze({
  initialCentreDb: -20,
  overallSpreadDb: 9,
  pitchSpreadDb: 7,
  sideSpreadDb: 5,
  privateSpreadDb: 8,
  pitchDecayOctaves: 1,
  detectionCeiling: 0.98,
  clearDirectionError: 0.02,
  uncertainDirectionError: 0.3,
  quickFractionMin: 0.18,
  quickFractionSpan: 0.74,
  quickLeadDb: 1.6,
  silentPriorTurns: 8,
  silentPriorPressesPerSide: 0.2,
  comparableGainFraction: 0.93,
  /**
   * The share of a pitch's left-right difference kept when both sides end with a level (owner,
   * 2026-12-01: keep the two sides from looking far apart by chance). Each side then stays within
   * what its own answers allow, so a difference the answers insist on is kept.
   */
  sideDifferenceKeptFraction: 0.5,
});
