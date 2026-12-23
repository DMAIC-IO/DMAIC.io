/** Benefit tracking: amounts, shares and totals per kind, with hand-computed values. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { summarize } from '../../../js/modules/benefit-tracking/domain/summary.js';
import { FULL, withLine } from './fixtures.js';

const EMPTY = { count: 0, planned: null, realized: null, share: null, incomplete: 0, unvalued: 0 };

suite('Benefit tracking — summary', () => {
  test('without lines there are no totals', () => {
    assertDeepEqual(summarize([]), { lines: [], hard: EMPTY, soft: EMPTY });
  });

  test('a line multiplies quantity and value; the share compares quantities', () => {
    const { lines } = summarize(FULL.benefits);
    assertDeepEqual(lines[0], { id: 'scrap', planned: 10000, realized: 8000, share: 0.8 });
    assertDeepEqual(lines[1], { id: 'rework', planned: 13500, realized: 15300, share: 340 / 300 });
  });

  test('a line without a money value still has a share and is in no sum', () => {
    const { lines, soft } = summarize(FULL.benefits);
    assertDeepEqual(lines[2], { id: 'calls', planned: null, realized: null, share: 0.75 });
    assertDeepEqual(soft, { count: 1, planned: null, realized: null, share: null, incomplete: 0, unvalued: 1 });
  });

  test('hard and soft are never added together', () => {
    const { hard, soft } = summarize(withLine('calls', { unitValue: 10 }).benefits);
    assertDeepEqual(hard, { count: 2, planned: 23500, realized: 23300, share: 23300 / 23500, incomplete: 0, unvalued: 0 });
    assertDeepEqual(soft, { count: 1, planned: 12000, realized: 9000, share: 0.75, incomplete: 0, unvalued: 0 });
  });

  test('a missing realised quantity is incomplete, not 0, and withholds the share of the total', () => {
    const { lines, hard } = summarize(withLine('rework', { realizedQuantity: null }).benefits);
    assertDeepEqual(lines[1], { id: 'rework', planned: 13500, realized: null, share: null });
    assertDeepEqual(hard, { count: 2, planned: 23500, realized: 8000, share: null, incomplete: 1, unvalued: 0 });
  });

  test('a missing planned quantity is incomplete too', () => {
    const { hard } = summarize(withLine('scrap', { plannedQuantity: null }).benefits);
    assertDeepEqual(hard, { count: 2, planned: 13500, realized: 23300, share: null, incomplete: 1, unvalued: 0 });
  });

  test('a line without a money value counts as incomplete, but does not withhold the share of the total', () => {
    const { hard } = summarize(withLine('calls', { kind: 'hard', realizedQuantity: null }).benefits);
    assertDeepEqual(hard, { count: 3, planned: 23500, realized: 23300, share: 23300 / 23500, incomplete: 1, unvalued: 1 });
  });

  test('an unplanned benefit is planned with 0: complete, without a share of its own', () => {
    const { lines, hard } = summarize(withLine('scrap', { plannedQuantity: 0 }).benefits);
    assertDeepEqual(lines[0], { id: 'scrap', planned: 0, realized: 8000, share: null });
    assertDeepEqual(hard, { count: 2, planned: 13500, realized: 23300, share: 23300 / 13500, incomplete: 0, unvalued: 0 });
  });

  test('a realised loss lowers the total', () => {
    const { lines, hard } = summarize(withLine('scrap', { realizedQuantity: -400 }).benefits);
    assertDeepEqual(lines[0], { id: 'scrap', planned: 10000, realized: -1000, share: -0.1 });
    assertEqual(hard.realized, 14300);
  });

  test('realised 0 is an entry', () => {
    const { lines, hard } = summarize(withLine('scrap', { realizedQuantity: 0 }).benefits);
    assertDeepEqual(lines[0], { id: 'scrap', planned: 10000, realized: 0, share: 0 });
    assertEqual(hard.incomplete, 0);
  });
});
