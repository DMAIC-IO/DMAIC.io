/**
 * D.Mike — Rare-Event Chart Engine Fixture Validation
 * Validates g and t chart limits.
 */

import { suite, test, assertAlmostEqual, assertEqual, assertDeepEqual } from '../test-utils.js';
import { analyze, computeGChart, benneyanTest } from '../../js/engines/rare-event-chart-engine.js';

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

const data = await loadFixture('../fixtures/control-charts/rare-event-chart.fixtures.json');

suite('Rare-Event Charts — g / t (fixture validation)', () => {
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

suite('Rare-Event Charts — Benneyan test (run length checked with SciPy norm.cdf)', () => {
  const CASES = [
    { name: 'four zeros in a row: the 3rd and the 4th are marked', values: [12, 7, 15, 0, 0, 0, 0, 9, 22, 5, 14, 8], runLength: 3, signals: [5, 6] },
    { name: 'no zeros', values: [5, 10, 8, 12, 7, 9], runLength: 3, signals: [] },
    { name: 'frequent events need a long run', values: [3, 0, 0, 1, 0, 2, 0, 0, 0, 0, 0, 0, 1, 4], runLength: 11, signals: [] },
    { name: 'only zeros never signal', values: [0, 0, 0, 0, 0], runLength: 30, signals: [] },
    { name: 'very rare events: one zero is enough', values: [0, 1500, 2200, 900], runLength: 1, signals: [0] },
  ];
  for (const c of CASES) {
    test(c.name, () => {
      assertDeepEqual(benneyanTest(c.values), { runLength: c.runLength, signals: c.signals });
      const g = computeGChart(c.values);
      assertEqual(g.zeroRunLength, c.runLength);
      assertDeepEqual(g.zeroRunSignals, c.signals);
    });
  }
  test('no run length for fewer than two values or a mean of −1 and below', () => {
    for (const v of [[], [0], [-3, -5]]) assertDeepEqual(benneyanTest(v), { runLength: null, signals: [] });
  });
});
