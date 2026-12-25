/**
 * Process capability: density curve of the histogram and values of the
 * probability plot (domain/charts.js).
 */
import { suite, test, assertAlmostEqual, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { densityCurve, probabilityValues } from '../../../js/modules/process-capability/domain/charts.js';
import { boxCoxCapability, quantileCapability } from '../../../js/engines/nonnormal-capability-engine.js';

const LIMITS = { lsl: 0.001, usl: 40, target: null };
const FITS = {
  lognormal: { 'μ_log': 0.5, 'σ_log': 0.6 },
  weibull: { k: 1.5, 'λ': 3 },
  exponential: { 'λ': 0.5 },
  gamma: { 'α': 2, 'β': 1 },
};
const VALUES = [0.4, 0.9, 1.3, 1.8, 2.2, 2.9, 3.7, 4.8, 6.1];
const fitted = (distribution, limits = LIMITS) => quantileCapability({ ...limits, distribution, params: FITS[distribution] }, VALUES);
const transformed = (lambda, limits = LIMITS) => boxCoxCapability(
  { ...limits, confidence: 0.95, withinMethod: 'averageMR', unbiased: true, mrSpan: 2, subgroupSize: 1 }, lambda, VALUES);
const area = (points) => points.slice(1).reduce((sum, [x, y], i) => sum + ((x - points[i][0]) * (y + points[i][1])) / 2, 0);

suite('process-capability: density curve', () => {
  for (const id of Object.keys(FITS)) {
    test(`${id}: at least 200 finite points with area 1`, () => {
      const curve = densityCurve(fitted(id), 'Name');
      assertTrue(curve.points.length >= 200, 'points');
      assertTrue(curve.points.flat().every(Number.isFinite), 'finite');
      assertEqual(curve.label, 'Name');
      assertAlmostEqual(area(curve.points), 1, 0.01);
    });
  }
  for (const [lambda, usl] of [[0, 120], [0.3, 40]]) {
    test(`Box-Cox λ = ${lambda}: the back-transformed normal density has area 1`, () => {
      const curve = densityCurve(transformed(lambda, { ...LIMITS, usl }), 'Name');
      assertAlmostEqual(area(curve.points), 1, 0.01);
    });
  }
  test('the curve spans data and limits, but starts at the data for a natural bound', () => {
    const wide = densityCurve(fitted('weibull'), '').points;
    assertDeepEqual([wide[0][0], wide.at(-1)[0]], [0.001, 40]);
    const natural = densityCurve(fitted('weibull', { lsl: 0, usl: 5, target: null }), '').points;
    assertDeepEqual([natural[0][0], natural.at(-1)[0]], [0.4, 6.1]);
  });
  for (const [what, limits, build] of [
    ['a distribution, USL far away', { lsl: null, usl: 5000, target: null }, (l) => fitted('gamma', l)],
    ['Box-Cox, USL far away', { lsl: null, usl: 5000, target: null }, (l) => transformed(0.3, l)],
    ['Box-Cox, λ = 0', { lsl: null, usl: 50000, target: null }, (l) => transformed(0, l)],
  ]) {
    test(`a limit far from the data leaves the curve fine: ${what}`, () => {
      const near = build({ ...limits, usl: 40 });
      const far = build(limits);
      const { points } = densityCurve(far, '');
      assertAlmostEqual(area(points), area(densityCurve(near, '').points), 0.02);
      assertTrue(points.slice(1).every(([x], i) => x > points[i][0]), 'ascending');
      assertEqual(points.at(-1)[0], limits.usl);
      const top = Math.max(...densityCurve(near, '').points.map((p) => p[1]));
      assertAlmostEqual(Math.max(...points.map((p) => p[1])), top, top * 0.01);
    });
  }
  /** Area under the curve per decade, f(x) · x · ln 10 over log₁₀ x. */
  const logArea = (points) => area(points.map(([x, y]) => [Math.log10(x), y * x * Math.LN10]));
  for (const id of Object.keys(FITS)) {
    test(`${id}: the places for a log axis cover the same range and share of values`, () => {
      const { points, logPoints } = densityCurve(fitted(id), '');
      assertTrue(logPoints.length >= 200 && logPoints.flat().every(Number.isFinite), 'points');
      assertTrue(logPoints.slice(1).every(([x], i) => x > logPoints[i][0]), 'ascending');
      assertDeepEqual([logPoints[0][0], logPoints.at(-1)[0]], [points[0][0], points.at(-1)[0]]);
      assertAlmostEqual(logArea(logPoints), 1, 0.01);
    });
  }
  test('Box-Cox on a log axis: area 1 as well', () => {
    assertAlmostEqual(logArea(densityCurve(transformed(0, { ...LIMITS, usl: 120 }), '').logPoints), 1, 0.01);
  });
  test('the normal evaluation has no curve of its own', () => {
    assertEqual(densityCurve({ evaluation: 'normal' }, ''), null);
  });
});

suite('process-capability: values of the probability plot', () => {
  test('normal: the values themselves', () => {
    assertDeepEqual(probabilityValues(VALUES, { evaluation: 'normal' }), VALUES);
  });
  test('Box-Cox: the transformed values', () => {
    const got = probabilityValues([1, Math.E], transformed(0));
    assertAlmostEqual(got[0], 0, 1e-12);
    assertAlmostEqual(got[1], 1, 1e-12);
  });
  test('a distribution: Φ⁻¹(F(x)), so its median gives 0 and its quantiles ±3', () => {
    const r = fitted('exponential');
    const got = probabilityValues([r.quantiles.low, r.quantiles.median, r.quantiles.high], r);
    [-3, 0, 3].forEach((z, i) => assertAlmostEqual(got[i], z, 1e-6));
  });
  test('values without a finite place are left out, far tails keep one', () => {
    const r = fitted('exponential');
    assertEqual(probabilityValues([2, 1e6], r).length, 1);
    assertTrue(probabilityValues([100], r)[0] > 8, 'upper tail');
  });
});
