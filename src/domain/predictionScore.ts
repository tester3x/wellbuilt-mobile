/** Directional error relative to the fixed prediction, centred on 100.
 * Equal height misses either side of a prediction have equal deviations.
 * Positive heights retain the existing performance-row eligibility contract. */
export function predictionScore(predicted: number, actual: number): number | null {
  if (!Number.isFinite(predicted) || !Number.isFinite(actual) || predicted <= 0 || actual <= 0) return null;
  const score = 100 + ((predicted - actual) / predicted) * 100;
  return Number.isFinite(score) ? score : null;
}
