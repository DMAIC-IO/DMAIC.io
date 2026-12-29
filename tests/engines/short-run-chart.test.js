/**
 * D.Mike — Short-Run (Z-MR) Engine Fixture Validation
 */

import { suite, test, assertAlmostEqual, assertEqual } from '../test-utils.js';
import { analyze, computeZMR } from '../../js/engines/short-run-chart-engine.js';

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

const data = await loadFixture('../fixtures/control-charts/short-run-chart.fixtures.json');

suite('Short-Run Z-MR (fixture validation)', () => {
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

const published = await loadFixture('../fixtures/control-charts/short-run-published.fixtures.json');

suite('Short-Run Z-MR — published example', () => {
  for (const { id, description, inputs, expected } of published.test_cases) {
    test(`${id}: ${description}`, () => {
      const chart = computeZMR(inputs.values, inputs.groups);
      const got = {
        ...chart,
        ...Object.fromEntries(['mean', 'sigma', 'mrBar'].map((key) => [key, chart.groups.map((g) => g[key])])),
      };
      for (const [key, want] of Object.entries(expected)) {
        const [a, b] = [[got[key]].flat(), [want].flat()];
        // The article prints the mean moving range of the first product only.
        if (key !== 'mrBar') assertEqual(a.length, b.length, key);
        const tol = key === 'z' ? published.tolerances.overrides.rounded_parameters : published.tolerances.default;
        b.forEach((v, k) => assertAlmostEqual(a[k], v, tol, `${key}[${k}]`));
      }
    });
  }
});
