/**
 * The words of the curve chart on the result page (result-curve R3): the key and the axis title.
 * Since 2026-11-26 the chart also carries the headphone traits, and the note on the shape is left
 * to the limits statement beside it. No line here compares one pitch with another (R2.3).
 */
export const resultCurveCopy = Object.freeze({
  /** Read out for the chart; the floors list under it gives every level in words (R3.2). */
  label: "Both ears across the pitches",
  axisTitle: "dB from your calibration",
  leftLegend: "Left",
  rightLegend: "Right",
  earlierLegend: "Earlier visit",
  /** The marks of an ear with no level, named in the key only when drawn. */
  belowFloorLegend: "Caught at limit",
  aboveCapLegend: "Not caught",
  unsureLegend: "No level",
  /** Beside the dashed line of the headphones' quiet cut. */
  quietCutLegend: "Quietest played",
});

/** A grid label, such as "−20" with a true minus sign, or "0". */
export function curveGridLabel(levelDb: number): string {
  const rounded = Math.round(levelDb);
  return rounded < 0 ? `−${Math.abs(rounded)}` : String(rounded);
}
