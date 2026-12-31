/**
 * D.Mike — design type "ccd" (designs/ccd.js)
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import ccd from '../../../js/modules/doe-planner/domain/designs/ccd.js';
import { stateWith, NO_SOURCE } from './state.js';

suite('doe-planner designs — ccd', () => {
  test('flags', () => {
    assertEqual(ccd.centerPoints, false);
    assertEqual(ccd.twoLevelOnly, false);
    assertEqual(ccd.dispersion, true);
  });

  test('needs two continuous factors, categorical ones do not count', () => {
    const withKinds = (/** @type {string[]} */ ...kinds) => stateWith({
      designType: 'ccd', factors: kinds.map((kind, i) => ['ABCD'[i], ['1', '2'], kind]),
    });
    const refused = { ok: false, reason: 'ccdTooFewContinuous' };
    assertEqual(ccd.isValid(withKinds('continuous', 'continuous'), NO_SOURCE), true);
    assertEqual(ccd.isValid(withKinds('continuous', 'categorical', 'continuous'), NO_SOURCE), true);
    assertDeepEqual(ccd.check(withKinds('continuous', 'categorical'), NO_SOURCE), refused);
    assertDeepEqual(ccd.check(withKinds('categorical', 'categorical'), NO_SOURCE), refused);
  });

  test('2^k + 2k + center points (default 3)', () => {
    assertEqual(ccd.runs(stateWith()), 4 + 4 + 3);
    assertEqual(ccd.runs(stateWith({ options: { ccdCenterPoints: 5 } })), 4 + 4 + 5);
  });

  test('resolution CCD', () => {
    assertEqual(ccd.resolution(stateWith()), 'CCD');
  });
});
