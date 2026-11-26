import { predictionScore } from '../predictionScore';
test('153-inch prediction uses equal signed deviations for the two 18-inch misses', () => {
  expect(predictionScore(153, 135)).toBeCloseTo(111.7647058824);
  expect(predictionScore(153, 153)).toBe(100);
  expect(predictionScore(153, 171)).toBeCloseTo(88.2352941176);
  expect([135, 153, 171].map(a => Math.round(predictionScore(153, a)! * 10) / 10)).toEqual([111.8, 100, 88.2]);
});
test('symmetry, direction and unit independence across small and large valid predictions', () => {
  for (const p of [0.1, 1, 12, 153, 240, 1000]) for (const part of [0.01, 0.05, 0.1, 0.3, 0.9]) {
    const high = predictionScore(p, p * (1 - part))!, low = predictionScore(p, p * (1 + part))!;
    expect(high - 100).toBeCloseTo(100 - low, 10);
    expect(high).toBeGreaterThan(100); expect(low).toBeLessThan(100);
    expect(predictionScore(p / 12, p * (1 + part) / 12)).toBeCloseTo(low, 10);
  }
});
test('invalid and overflow inputs are excluded, not scored as zero percent', () => {
  for (const value of [0, -1, NaN, Infinity, -Infinity]) {
    expect(predictionScore(value, 153)).toBeNull(); expect(predictionScore(153, value)).toBeNull();
  }
  expect(predictionScore(Number.MIN_VALUE, Number.MAX_VALUE)).toBeNull();
});
test('extreme valid errors preserve direction without clamping; closeness cannot cancel opposite misses', () => {
  expect(predictionScore(10, 30)).toBe(-100);
  const rows = [predictionScore(153, 135)!, predictionScore(153, 171)!];
  const meanCloseness = rows.reduce((sum, score) => sum + 100 - Math.abs(100 - score), 0) / rows.length;
  expect(meanCloseness).toBeCloseTo(88.2352941176);
});
