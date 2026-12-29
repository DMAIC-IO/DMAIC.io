/**
 * Common range of stacked strips on a log axis, and the interrupted line.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { logStripRange, brokenPath } from '../../../js/core/chart/strip-range.js';

suite('strip range on a log axis', () => {
  test('smallest positive to largest value of all lists; values ≤ 0 are counted', () => {
    assertDeepEqual(logStripRange([[5, -1], [0, 200], [], [0.3]]), { min: 0.3, max: 200, skipped: 2, usable: true });
  });

  test('missing values are neither range nor skipped', () => {
    assertDeepEqual(logStripRange([[NaN, 2, Infinity, null, undefined]]), { min: 2, max: 2, skipped: 0, usable: true });
  });

  test('without a positive value the axis is not usable', () => {
    assertEqual(logStripRange([[-3, 0]]).usable, false);
    assertEqual(logStripRange([[-3, 0]]).skipped, 2);
    assertEqual(logStripRange([]).usable, false);
  });
});

suite('interrupted path', () => {
  test('a point without a place starts a new part', () => {
    assertEqual(brokenPath([{ x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: NaN }, { x: 7, y: 8 }]), 'M1,2L3,4M7,8');
  });

  test('nothing to draw: empty', () => {
    assertEqual(brokenPath([]), '');
    assertEqual(brokenPath([{ x: 1, y: NaN }]), '');
  });
});
