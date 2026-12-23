/**
 * D.Mike — Lenth Engine Tests
 *
 * Reference: filtration-rate experiment, Montgomery, Design and Analysis of
 * Experiments (unreplicated 2^4); limits recomputed with SciPy.
 */

import { suite, test, assertEqual, assertDeepEqual, assertClose } from '../test-utils.js';
import { lenth } from '../../js/engines/lenth-engine.js';

const FILTRATION = [21.625, 3.125, 9.875, 14.625, 0.125, -18.125, 16.625, 2.375, -0.375, -1.125, 1.875, 4.125, -1.625, -2.625, 1.375];

suite('Lenth', () => {
  test('filtration rate 2^4 (Montgomery)', () => {
    const r = lenth(FILTRATION, 0.05);
    assertClose(r.pse, 2.625, 1e-12);
    assertEqual(r.df, 5);
    assertClose(r.me, 6.747777, 1e-5);
  });

  test('fractional degrees of freedom', () => {
    const r = lenth([10, -6, 1, 4, 0.5, -0.8, 0.3], 0.05);
    assertClose(r.pse, 0.975, 1e-12);
    assertClose(r.me, 3.67002, 1e-5);
  });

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
