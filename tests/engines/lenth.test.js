/**
 * D.Mike — Lenth Engine Tests
 *
 * Reference: filtration-rate experiment, Montgomery, Design and Analysis of
 * Experiments (unreplicated 2^4); limits recomputed with the R package BsMD.
 */

import { suite, test, assertEqual, assertDeepEqual, assertAlmostEqual } from '../test-utils.js';
import { lenth } from '../../js/engines/lenth-engine.js';

const data = await (await fetch(new URL('../fixtures/doe/lenth.fixtures.json', import.meta.url))).json();

suite('Lenth', () => {
  for (const tc of data.test_cases) {
    test(`${tc.id}: ${tc.description}`, () => {
      const r = lenth(tc.inputs.effects, tc.inputs.alpha);
      for (const [key, value] of Object.entries(tc.expected)) assertAlmostEqual(r[key], value, data.tolerances.default, key);
    });
  }

  test('two effects or no noise: no limit', () => {
    assertEqual(lenth([1, 2], 0.05), null);
    assertEqual(lenth([5, 0, 0, 0], 0.05), null);
  });

  test('the input is not reordered', () => {
    const c = [3, 1, 2];
    lenth(c, 0.05);
    assertDeepEqual(c, [3, 1, 2]);
  });
});
