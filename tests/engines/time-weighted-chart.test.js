/**
 * D.Mike — Time-Weighted Control Chart Engine Fixture Validation
 * Validates EWMA and tabular CUSUM mechanics + signal counts.
 */

import { suite, test, assertAlmostEqual, assertEqual } from '../test-utils.js';
import { analyze, computeCUSUM, computeEWMA } from '../../js/engines/time-weighted-chart-engine.js';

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

const data = await loadFixture('../fixtures/control-charts/time-weighted-chart.fixtures.json');

suite('Time-Weighted Charts — EWMA / CUSUM (fixture validation)', () => {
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

const nist = await loadFixture('../fixtures/control-charts/time-weighted-nist.fixtures.json');

suite('Time-Weighted Charts — every point of the NIST handbook examples', () => {
  for (const { id, description, inputs: i, expected } of nist.test_cases) {
    test(`${id}: ${description}`, () => {
      const chart = i.mode === 'ewma' ? computeEWMA(i.values, i.target, i.sigma, i.lambda, i.L)
        : computeCUSUM(i.values, i.target, i.sigma, i.kSigma, i.hSigma);
      const got = i.mode === 'ewma'
        ? { ...chart, uclSteady: chart.cl + i.L * chart.sigmaSteady, lclSteady: chart.cl - i.L * chart.sigmaSteady }
        : { ...chart, signals: [...chart.signalsHi, ...chart.signalsLo] };
      for (const [key, want] of Object.entries(expected)) {
        const [a, b] = [[got[key]].flat(), [want].flat()];
        assertEqual(a.length, b.length, key);
        b.forEach((v, k) => assertAlmostEqual(a[k], v, key === 'signals' ? 0 : nist.tolerances.default, `${key}[${k}]`));
      }
    });
  }
});
