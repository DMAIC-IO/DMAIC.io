/**
 * D.Mike — design type "bb" (designs/bb.js)
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import bb from '../../../js/modules/doe-planner/domain/designs/bb.js';
import { stateWith, NO_SOURCE } from './state.js';

const three = (extra = {}) => stateWith({
  designType: 'bb',
  factors: [['A', ['-1', '0', '1']], ['B', ['-1', '0', '1']], ['C', ['-1', '0', '1']]],
  ...extra,
});

suite('doe-planner designs — bb', () => {
  test('flags', () => {
    assertEqual(bb.centerPoints, false);
    assertEqual(bb.dispersion, true);
  });

  test('available for 3 to 7 continuous factors only', () => {
    assertEqual(bb.available(three()), true);
    assertEqual(bb.available(stateWith({ designType: 'bb' })), false);
    assertDeepEqual(bb.check(stateWith({ designType: 'bb' }), NO_SOURCE), { ok: false, reason: 'bbUnavailable' });
    assertEqual(bb.isValid(three(), NO_SOURCE), true);
  });

  test('categorical factors do not count', () => {
    const mixed = (/** @type {number} */ continuous) => stateWith({
      designType: 'bb',
      factors: Array.from({ length: continuous + 1 }, (_, i) => ['ABCDEFGHJ'[i], ['1', '2'], i < continuous ? 'continuous' : 'categorical']),
    });
    assertDeepEqual(bb.check(mixed(2), NO_SOURCE), { ok: false, reason: 'bbUnavailable' });
    assertEqual(bb.isValid(mixed(3), NO_SOURCE), true);
    assertEqual(bb.isValid(mixed(7), NO_SOURCE), true);
    assertEqual(bb.isValid(mixed(8), NO_SOURCE), false);
  });

  test('pairs × 4 + center points; ? when unavailable', () => {
    assertEqual(bb.runs(three()), 3 * 4 + 3);
    assertEqual(bb.runs(three({ options: { bbCenterPoints: 5 } })), 3 * 4 + 5);
    assertEqual(bb.runs(stateWith({ designType: 'bb' })), '?');
  });

  test('resolution BB', () => {
    assertEqual(bb.resolution(three()), 'BB');
  });
});
