/** Benefit tracking: bookings per month — window, gaps, projection, never counted twice. Hand-computed values. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { monthlyOf, monthlyResults, realizedQuantityOf } from '../../../js/modules/benefit-tracking/domain/monthly.js';
import { summarize } from '../../../js/modules/benefit-tracking/domain/summary.js';
import { computePayback } from '../../../js/modules/benefit-tracking/domain/payback.js';
import { COSTS, FULL, bookings, withLine } from './fixtures.js';

const line = (/** @type {any[]} */ list) => withLine('scrap', { bookings: list }).benefits[0];

suite('Benefit tracking — bookings per month', () => {
  test('without a booked quantity the yearly entry applies', () => {
    assertDeepEqual(monthlyResults(FULL.benefits), []);
    for (const none of [[], bookings([2026, 1, null])]) {
      assertEqual(monthlyOf(line(none)), null);
      assertEqual(realizedQuantityOf(line(none)), 3200);
    }
  });

  test('a few months are projected to a year', () => {
    // (300 + 200 + 400) / 3 × 12
    assertDeepEqual(monthlyOf(line(bookings([2026, 1, 300], [2026, 2, 200], [2026, 3, 400]))),
      { id: 'scrap', months: 3, from: '2026-01', to: '2026-03', booked: 900, perYear: 3600 });
  });

  test('twelve months are their plain sum, also with decimals', () => {
    const year = bookings(...Array.from({ length: 12 }, (_, i) => /** @type {[number, number, number]} */ ([2026, i + 1, 0.1])));
    const { months, booked, perYear } = /** @type {any} */ (monthlyOf(line(year)));
    assertEqual(months, 12);
    assertEqual(perYear, booked);
  });

  test('only the twelve months up to the latest one count, across the turn of the year and in any order', () => {
    // 06/2025 is the 13th month back from 06/2026
    const list = bookings([2026, 6, 100], [2025, 6, 9999], [2025, 7, 300], [2025, 12, 200]);
    assertDeepEqual(monthlyOf(line(list)), { id: 'scrap', months: 3, from: '2025-07', to: '2026-06', booked: 600, perYear: 2400 });
  });

  test('a month without a quantity is a gap, 0 is an entry, a loss counts', () => {
    assertEqual(monthlyOf(line(bookings([2026, 1, 300], [2026, 2, null])))?.perYear, 3600);
    assertEqual(monthlyOf(line(bookings([2026, 1, 300], [2026, 2, 0])))?.perYear, 1800);
    assertEqual(monthlyOf(line(bookings([2026, 1, 300], [2026, 2, -100])))?.perYear, 1200);
  });

  test('bookings replace the yearly entry in amounts, totals and payback, they are not added', () => {
    const { benefits } = withLine('scrap', { bookings: bookings([2026, 1, 300], [2026, 2, 200], [2026, 3, 400]) });
    const { lines, hard } = summarize(benefits);
    assertDeepEqual(lines[0], { id: 'scrap', planned: 10000, realized: 9000, share: 0.9 });
    assertDeepEqual([hard.planned, hard.realized], [23500, 24300]);
    // 12780 / (24300 − 2000) × 12
    assertEqual(computePayback(benefits, COSTS).realized.months, 12780 / 22300 * 12);
  });

  test('bookings complete a line without a yearly entry', () => {
    const { benefits } = withLine('scrap', { realizedQuantity: null, bookings: bookings([2026, 1, 300]) });
    assertEqual(summarize(benefits).hard.incomplete, 0);
  });
});
