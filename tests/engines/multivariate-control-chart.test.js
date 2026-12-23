/**
 * D.Mike — Multivariate Control Chart Engine Fixture Validation
 * Validates Hotelling T² UCL and signal counts.
 */

import { suite, test, assertAlmostEqual, assertEqual } from '../test-utils.js';
import { analyze, computeHotellingT2, minBaselineRows } from '../../js/engines/multivariate-chart-engine.js';

async function loadFixture(path) {
  const resp = await fetch(new URL(path, import.meta.url));
  return resp.json();
}

function getTol(tc, tolerances) {
  const key = tc.tolerance_override;
  return key && tolerances.overrides?.[key]
    ? tolerances.overrides[key]
    : tolerances.default;
}

const data = await loadFixture('../fixtures/control-charts/multivariate-control-chart.fixtures.json');

suite('Multivariate Control Charts — Hotelling T² (fixture validation)', () => {
  for (const tc of data.test_cases) {
    if (!tc.expected || Object.keys(tc.expected).length === 0) continue;

    test(`${tc.id}: ${tc.description}`, () => {
      const got = analyze(tc.inputs);
      const tol = getTol(tc, data.tolerances);

      for (const [key, val] of Object.entries(tc.expected)) {
        const actual = got[key];
        if (typeof val === 'number') {
          assertAlmostEqual(actual, val, tol,
            `${tc.id}: ${key} = ${actual}, expected ${val}`);
        } else {
          assertEqual(actual, val,
            `${tc.id}: ${key} = ${actual}, expected ${val}`);
        }
      }
    });
  }
});

suite('Multivariate Control Charts — Phase I and Phase II limits', () => {
  // Reference: R qcc limits.T2.single (Tracy, Young, Mason 1992), computed with
  // scipy.stats: Phase I (m−1)²/m · Beta(1−α; p/2, (m−p−1)/2),
  // Phase II p(m+1)(m−1)/(m(m−p)) · F(1−α; p, m−p).
  /** @param {number} m @param {number} p Deterministic, non-singular rows. */
  const rowsOf = (m, p) => Array.from({ length: m }, (_, i) => Array.from({ length: p }, (_c, j) => Math.sin((i + 1) * (j + 1.3)) + 0.1 * j * i));
  for (const [m, p, alpha, want] of [
    [4, 2, 0.0027, 2.2499835975], [5, 3, 0.01, 3.1998026038530827], [10, 2, 0.0027, 6.605179822327215], [10, 5, 0.05, 7.181640006990373],
    [20, 3, 0.01, 8.990074592463317], [40, 2, 0.0027, 10.404977960625562], [200, 3, 0.0027, 13.763242205344117],
  ]) {
    test(`Phase I limit m = ${m}, p = ${p}, α = ${alpha}`, () => {
      assertAlmostEqual(computeHotellingT2(rowsOf(m, p), { alpha }).uclBaseline, want, 1e-6);
    });
  }

  test('baseline rows are checked against the Phase I limit, later rows against the Phase II limit', () => {
    const rows = rowsOf(20, 2);
    const base = computeHotellingT2(rows, { alpha: 0.5 });
    assertEqual(base.signals.join(), base.t2.flatMap((v, i) => (v > base.uclBaseline ? [i] : [])).join());
    const split = computeHotellingT2(rows, { alpha: 0.5, baselineEnd: 10 });
    assertEqual(split.signals.join(), split.t2.flatMap((v, i) => (v > (i < 10 ? split.uclBaseline : split.ucl) ? [i] : [])).join());
    assertEqual(split.uclBaseline < split.ucl, true);
  });
});

suite('Multivariate Control Charts — covariance from successive differences', () => {
  const rows = [[1, 5], [2, 3], [3, 8], [4, 5], [5, 1], [7, 2], [6, 6]];
  test('minBaselineRows: p + 2 for all values, more for differences', () => {
    assertEqual([2, 3, 4, 5, 10].map((p) => minBaselineRows(p)).join(), '4,5,6,7,12');
    assertEqual([2, 3, 4, 5, 10].map((p) => minBaselineRows(p, 'successive')).join(), '6,7,9,10,18');
  });
  test('without a method the sample covariance is used', () => {
    assertEqual(JSON.stringify(computeHotellingT2(rows)), JSON.stringify(computeHotellingT2(rows, { covarianceMethod: 'sample' })));
  });
  test('S follows from the differences, too few rows throw', () => {
    // Σ d₁² = 1+1+1+1+4+1 = 9 → 9 / (2·6)
    assertAlmostEqual(computeHotellingT2(rows, { covarianceMethod: 'successive' }).cov[0][0], 0.75, 1e-12);
    let code = null;
    try { computeHotellingT2(rows, { covarianceMethod: 'successive', baselineEnd: 5 }); } catch (e) { code = e.code; }
    assertEqual(code, 'baselineTooSmall');
  });
});

suite('Multivariate Control Charts — Fehlercodes', () => {
  const codeOf = (fn) => { try { fn(); return null; } catch (e) { return e.code; } };
  test('explicit baseline below p + 2 -> baselineTooSmall, not all rows', () => {
    const rows = [[1, 5], [2, 3], [3, 8], [4, 5], [5, 1], [7, 2]];
    for (const baselineEnd of [0, 1, 2, 3]) assertEqual(codeOf(() => computeHotellingT2(rows, { baselineEnd })), 'baselineTooSmall');
    assertEqual(computeHotellingT2(rows, { baselineEnd: 4 }).m, 4);
  });
  test('konstante Spalte -> singular', () => {
    const rows = [[1, 5], [2, 5], [3, 5], [4, 5], [5, 5]];
    assertEqual(codeOf(() => computeHotellingT2(rows)), 'singular');
  });
  test('Basisphase zu klein -> baselineTooSmall', () => {
    const rows = [[1, 2], [2, 1], [4, 4]];
    assertEqual(codeOf(() => computeHotellingT2(rows)), 'baselineTooSmall');
  });
  test('Fehlermeldung bleibt englisch', () => {
    let msg = null;
    try { computeHotellingT2([[1, 5], [2, 5], [3, 5], [4, 5]]); } catch (e) { msg = e.message; }
    assertEqual(msg, 'invertMatrix: singular matrix');
  });
});
