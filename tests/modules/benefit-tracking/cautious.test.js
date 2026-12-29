/**
 * Benefit tracking: the cautious value — both directions, every reason, totals.
 * Reference values: finding E-012 (Melzer 2019, PDF p. 108), recomputed in
 * Python from 5780/77762 and 603/23480 defective parts, 200 000 parts a year,
 * unpooled normal interval with z = 1.959964.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { computeCautious, goalFactor } from '../../../js/modules/benefit-tracking/domain/cautious.js';
import { FULL, GOAL, bookings, charterSource, withLine } from './fixtures.js';

const near = (/** @type {number|null} */ a, /** @type {number} */ b, /** @type {number} */ tol) => assertTrue(a !== null && Math.abs(a - b) <= tol, `${a} ≈ ${b}`);
const LINK = { instanceId: 'pc', goalId: 'g1' };
/** The cautious result of the line `scrap`. @param {object} goal @param {object} [line] @returns {any} */
const scrap = (goal, line = {}) => computeCautious(withLine('scrap', { goal: LINK, ...line }).benefits, charterSource({ pc: [{ ...GOAL, ...goal }] })).lines[0];

suite('Benefit tracking — cautious value', () => {
  test('a reduction is scaled to the upper limit', () => {
    // (38 − 36) / (38 − 33) = 0.4; 3200 × 0.4 = 1280; × 2.5 = 3200
    const line = scrap({});
    assertDeepEqual(line, {
      id: 'scrap', status: 'ok', missing: [], unreadable: [], direction: 'decrease', baseline: 38, current: 33, limit: 36, factor: 0.4, quantity: 1280, amount: 3200,
    });
  });

  test('an increase is scaled to the lower limit', () => {
    // (50 − 43) / (51 − 43) = 7/8
    const line = scrap({ baseline: '43 °C', currentValue: '51 °C', confidenceInterval: '[50; 52]', targetValue: '≥ 50' });
    assertDeepEqual([line.direction, line.limit, line.factor, line.quantity], ['increase', 50, 7 / 8, 2800]);
  });

  test('reference E-012: 9 730 parts at the estimate, 9 180 at the limit of the difference', () => {
    const goal = { baseline: '7,433 %', currentValue: '2,568 %', confidenceInterval: '[2,293 %; 2,843 %]', targetValue: '2 %' };
    const line = scrap(goal, { realizedQuantity: 200000 * 0.04865, unitValue: 8.34 });
    near(line.quantity, 9180, 0.01);
    near(line.amount, 76561.2, 0.1);
  });

  test('reference E-012: with the interval of the current value only, 9 325 parts', () => {
    const goal = { baseline: '0.07432936', currentValue: '0.02568143', confidenceInterval: '[0.02365814; 0.02770473]', targetValue: '0.02' };
    const line = scrap(goal, { realizedQuantity: 9729.58659 });
    near(line.factor, 0.95840944, 1e-6);
    near(line.quantity, 9324.92765, 0.01);
  });

  test('an interval that reaches the baseline shows that nothing is proven', () => {
    assertEqual(scrap({ confidenceInterval: '[28; 38]' }).quantity, 0);
    // (38 − 43) / (38 − 33) = −1
    assertEqual(scrap({ confidenceInterval: '[23; 43]' }).quantity, -3200);
  });

  test('a loss is never made smaller', () => {
    assertDeepEqual([scrap({}, { realizedQuantity: -400 }).quantity, scrap({}, { realizedQuantity: 0 }).quantity], [-400, 0]);
  });

  test('booked months are the quantity to scale', () => {
    // 300 × 12 × 0.4
    near(scrap({}, { bookings: bookings([2026, 1, 300]) }).quantity, 1440, 1e-9);
  });

  test('what is missing or unreadable in the goal is named, no value is made up', () => {
    const none = scrap({ baseline: undefined, confidenceInterval: ' ' });
    assertDeepEqual([none.status, none.missing, none.factor, none.amount], ['valuesMissing', ['baseline', 'interval'], null, null]);
    const odd = scrap({ currentValue: 'better', confidenceInterval: '31,36' });
    assertDeepEqual([odd.status, odd.unreadable, odd.amount], ['valuesUnreadable', ['current', 'interval'], null]);
  });

  test('the other reasons', () => {
    assertEqual(goalFactor({ ...GOAL, targetValue: '38' }).status, 'noDirection');
    assertEqual(goalFactor({ ...GOAL, currentValue: '30' }).status, 'intervalMismatch');
    assertEqual(goalFactor({ ...GOAL, currentValue: '38', confidenceInterval: '[36; 40]' }).status, 'noImprovement');
    assertEqual(goalFactor({ ...GOAL, targetValue: '45' }).status, 'noImprovement');
    const open = scrap({}, { realizedQuantity: null });
    assertDeepEqual([open.status, open.factor, open.quantity], ['quantityMissing', 0.4, null]);
    const status = (/** @type {any} */ goal, /** @type {any} */ src) => computeCautious(withLine('scrap', { goal }).benefits, src).lines[0].status;
    const src = charterSource({ pc: [GOAL] });
    assertEqual(status(null, src), 'notLinked');
    assertEqual(status(undefined, src), 'notLinked');
    assertEqual(status({ instanceId: 'pc', goalId: 'gone' }, src), 'goalMissing');
    assertEqual(status({ instanceId: 'gone', goalId: 'g1' }, src), 'goalMissing');
    assertEqual(status(LINK, charterSource({ pc: 'not_loaded' })), 'goalUnread');
  });

  test('a total stays open until every line with a money value has a cautious amount', () => {
    const src = charterSource({ pc: [GOAL] });
    const one = withLine('scrap', { goal: LINK });
    assertDeepEqual(computeCautious(one.benefits, src).hard, { amount: null, open: 1 });
    one.benefits[1].goal = LINK;
    // 3200 + 340 × 0.4 × 45
    near(computeCautious(one.benefits, src).hard.amount, 9320, 1e-9);
    assertDeepEqual(computeCautious(one.benefits, src).soft, { amount: null, open: 0 });
    assertEqual(computeCautious([], src).hard.amount, null);
  });

  test('without a link no other module is read', () => {
    const src = /** @type {any} */ ({ read() { throw new Error('read'); }, list() { throw new Error('list'); } });
    assertDeepEqual(computeCautious(FULL.benefits, src).lines.map((l) => l.status), ['notLinked', 'notLinked', 'notLinked']);
  });
});
