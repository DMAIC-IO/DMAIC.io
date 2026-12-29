/**
 * D.Mike — Dixon's Q test: the table of critical values
 * One-sided against Verma and Quiroz-Ruiz (2006); two-sided reads the table at
 * α/2, as Rorabacher (1991) and the R package dixonTest do.
 */
import { suite, test, assertAlmostEqual, assertEqual } from '../test-utils.js';
import { _internal, dixonQTest } from '../../js/engines/outlier-test-engine.js';

const { dixonCritical } = _internal;
const data = await (await fetch(new URL('../fixtures/outliers/dixon-critical-values.fixtures.json', import.meta.url))).json();

suite('Dixon Q — critical values', () => {
  for (const tc of data.test_cases) {
    test(tc.description, () => {
      tc.inputs.n.forEach((n, k) => {
        assertAlmostEqual(dixonCritical(n, tc.inputs.alpha, tc.inputs.side), tc.expected.values[k], data.tolerances.default, `n = ${n}`);
      });
    });
  }

  test('two-sided uses the one-sided value at half the level', () => {
    for (let n = 3; n <= 30; n++) {
      for (const alpha of [0.2, 0.1, 0.07, 0.05, 0.02, 0.01]) {
        assertEqual(dixonCritical(n, alpha, 'two-sided'), dixonCritical(n, alpha / 2, 'upper'), `n = ${n}, α = ${alpha}`);
      }
    }
  });

  // LibreTexts, Analytical Chemistry 2.1 (Harvey), appendix 16.6, after Rorabacher (1991)
  test('two-sided r10 as printed for n = 3 to 7', () => {
    const printed = { 0.1: [0.941, 0.765, 0.642, 0.56, 0.507], 0.05: [0.97, 0.829, 0.71, 0.625, 0.568], 0.01: [0.994, 0.926, 0.821, 0.74, 0.68] };
    for (const [alpha, values] of Object.entries(printed)) {
      values.forEach((v, k) => assertEqual(dixonCritical(k + 3, Number(alpha), 'two-sided'), v, `n = ${k + 3}, α = ${alpha}`));
    }
  });

  test('n = 26 at 1 % one-sided is 0.482', () => assertEqual(dixonCritical(26, 0.01, 'upper'), 0.482));

  test('the values fall with n within a ratio and with α', () => {
    for (let n = 3; n <= 30; n++) {
      const row = [0.1, 0.05, 0.025, 0.01, 0.005].map((a) => dixonCritical(n, a, 'upper'));
      row.slice(1).forEach((v, k) => assertEqual(v > row[k], true, `n = ${n}`));
      if (![3, 8, 11, 14].includes(n)) row.forEach((v, k) => assertEqual(v < dixonCritical(n - 1, [0.1, 0.05, 0.025, 0.01, 0.005][k], 'upper'), true, `n = ${n}`));
    }
  });

  test('levels outside the table use its edge', () => {
    assertEqual(dixonCritical(10, 0.0001, 'two-sided'), dixonCritical(10, 0.01, 'two-sided'));
    assertEqual(dixonCritical(10, 0.5, 'two-sided'), dixonCritical(10, 0.2, 'two-sided'));
  });

  test('the same gap can be an outlier one-sided but not two-sided', () => {
    const values = [0.189, 0.167, 0.187, 0.183, 0.186, 0.182, 0.181, 0.184, 0.181, 0.177];
    assertEqual(dixonQTest(values, 0.05, 'lower').reject, true);
    assertEqual(dixonQTest(values, 0.05, 'two-sided').reject, false);
  });
});
