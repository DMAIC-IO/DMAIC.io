/** Benefit tracking: project costs and payback, with hand-computed values and every reason. */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { computePayback } from '../../../js/modules/benefit-tracking/domain/payback.js';
import { FULL, COSTS, withLine, withCost } from './fixtures.js';

const status = (/** @type {any} */ p) => [p.planned.status, p.realized.status];
/** @param {number|null} actual @param {number} expected */
const near = (actual, expected) => assertTrue(actual !== null && Math.abs(actual - expected) < 1e-9, `${actual} instead of ${expected}`);

suite('Benefit tracking — payback', () => {
  test('one-off costs divided by hard benefit minus running costs, in months', () => {
    const p = computePayback(FULL.benefits, COSTS);
    // planned 11750 / (23500 − 2000) × 12, realised 12780 / (23300 − 2000) × 12
    near(p.planned.months, 11750 / 21500 * 12);
    near(p.realized.months, 7.2);
    assertDeepEqual([p.planned.once, p.planned.yearly, p.realized.once, p.realized.yearly], [11750, 2000, 12780, 2000]);
    assertDeepEqual(status(p), ['ok', 'ok']);
  });

  test('soft benefits never count', () => {
    const p = computePayback(withLine('calls', { unitValue: 10 }).benefits, COSTS);
    near(p.realized.months, 7.2);
  });

  test('without costs there is no payback', () => {
    assertDeepEqual(computePayback(FULL.benefits, []).planned, { once: null, yearly: null, months: null, status: 'noCosts' });
  });

  test('a missing amount withholds the payback of its side only', () => {
    const p = computePayback(FULL.benefits, withCost('scale', { actual: null }));
    assertDeepEqual(status(p), ['ok', 'costsIncomplete']);
    assertDeepEqual([p.realized.once, p.realized.months], [1780, null]);
  });

  test('without a hard benefit that has a value there is none', () => {
    const soft = FULL.benefits.map((b) => ({ ...b, kind: /** @type {const} */ ('soft') }));
    assertDeepEqual(status(computePayback(soft, COSTS)), ['noBenefit', 'noBenefit']);
    assertDeepEqual(status(computePayback(FULL.benefits.map((b) => ({ ...b, unitValue: null })), COSTS)), ['noBenefit', 'noBenefit']);
  });

  test('a missing quantity withholds the payback of its side; a hard line without a value does not', () => {
    assertDeepEqual(status(computePayback(withLine('scrap', { realizedQuantity: null }).benefits, COSTS)), ['ok', 'benefitIncomplete']);
    assertDeepEqual(status(computePayback(withLine('calls', { kind: 'hard', realizedQuantity: null }).benefits, COSTS)), ['ok', 'ok']);
  });

  test('a benefit that only equals the running costs recovers nothing', () => {
    const p = computePayback(FULL.benefits, withCost('service', { planned: 23500, actual: 30000 }));
    assertDeepEqual(status(p), ['notCovered', 'notCovered']);
    assertEqual(p.planned.months, null);
  });

  test('only running costs: recovered from the start', () => {
    assertEqual(computePayback(FULL.benefits, COSTS.filter((c) => c.recurrence === 'yearly')).planned.months, 0);
  });
});
