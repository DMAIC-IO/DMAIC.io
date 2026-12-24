/** Benefit tracking: the model — defaults, commands, limit, ranges, invariant with repair, derived. */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { setFields } from '../../../js/core/model.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { MAX_BENEFITS, MAX_BOOKINGS, MAX_COSTS, State } from '../../../js/modules/benefit-tracking/domain/model.js';
import { COSTS, FULL, GOAL, bookings, charterSource, withCost, withLine } from './fixtures.js';

/** @param {() => any} fn @returns {any} the thrown error */
function errorOf(fn) {
  try { fn(); } catch (err) { return err; }
  throw new Error('Expected function to throw');
}
/** @param {object} data @returns {any} */
const load = (data) => State.fromJSON(structuredClone(data));
/** @param {any} m @returns {any} the stored state without `_schema` */
function stored(m) {
  const { _schema, ...rest } = structuredClone(m.toJSON());
  return rest;
}

suite('Benefit tracking model', () => {
  test('a fresh state is empty, in euros', () => {
    const m = new State();
    assertDeepEqual(stored(m), { currency: 'EUR', benefits: [], costs: [] });
    assertEqual(m.hasContent(), false);
  });

  test('addBenefit appends an empty hard line and returns its id', () => {
    const m = new State();
    const id = m.addBenefit({});
    assertDeepEqual(stored(m).benefits, [
      { id, name: '', kind: 'hard', unit: '', unitValue: null, plannedQuantity: null, realizedQuantity: null, confirmedBy: '' },
    ]);
  });

  test('at the limit addBenefit is refused with a hint', () => {
    const m = new State();
    for (let i = 0; i < MAX_BENEFITS; i++) m.addBenefit({});
    assertEqual(errorOf(() => m.addBenefit({})).hintKey, 'maxBenefits');
    assertEqual(m.benefits.length, MAX_BENEFITS);
    assertEqual(/** @type {any} */ (State.schema.fields.benefits).maxCount, MAX_BENEFITS);
  });

  test('removeBenefit removes the line, an unknown id is refused', () => {
    const m = load(FULL);
    m.removeBenefit({ benefitId: 'rework' });
    assertDeepEqual(m.benefits.map((/** @type {any} */ b) => b.id), ['scrap', 'calls']);
    assertEqual(errorOf(() => m.removeBenefit({ benefitId: 'nope' })).param, 'benefitId');
  });

  test('a loss may be realised, but neither planned nor valued', () => {
    const m = load(FULL);
    setFields(m, { benefits: withLine('scrap', { realizedQuantity: -5 }).benefits });
    assertEqual(m.benefits[0].realizedQuantity, -5);
    for (const bad of [{ plannedQuantity: -1 }, { unitValue: -1 }]) {
      errorOf(() => setFields(m, { benefits: withLine('scrap', bad).benefits }));
    }
    errorOf(() => setFields(m, { currency: 'GBP' }));
    assertEqual(m.benefits[0].plannedQuantity, 4000);
  });

  test('every line needs an id of its own; loading repairs it', () => {
    const twice = [FULL.benefits[0], { ...FULL.benefits[1], id: 'scrap' }, { ...FULL.benefits[2], id: '' }];
    errorOf(() => setFields(load(FULL), { benefits: structuredClone(twice) }));
    const m = /** @type {any} */ (State.fromJSON({ ...FULL, benefits: structuredClone(twice) }, { repair: true }));
    assertEqual(m.benefits.length, 3);
    assertDeepEqual(m.benefits.map((/** @type {any} */ b) => b.name), FULL.benefits.map((b) => b.name));
    assertTrue(new Set(m.benefits.map((/** @type {any} */ b) => b.id)).size === 3, 'ids differ');
  });

  test('the state survives storing and loading', () => {
    assertDeepEqual(stored(load(load(FULL).toJSON())), FULL);
  });

  test('addCost appends an empty one-off cost up to the limit, removeCost removes it', () => {
    const m = /** @type {any} */ (new State());
    const id = m.addCost({});
    assertDeepEqual(stored(m).costs, [{ id, name: '', recurrence: 'once', planned: null, actual: null }]);
    while (m.costs.length < MAX_COSTS) m.addCost({});
    assertEqual(errorOf(() => m.addCost({})).hintKey, 'maxCosts');
    assertEqual(/** @type {any} */ (State.schema.fields.costs).maxCount, MAX_COSTS);
    m.removeCost({ costId: id });
    assertEqual(m.costs.length, MAX_COSTS - 1);
    assertEqual(errorOf(() => m.removeCost({ costId: 'nope' })).param, 'costId');
  });

  test('costs are never negative and need an id of their own', () => {
    const m = load({ ...FULL, costs: COSTS });
    for (const bad of [{ planned: -1 }, { actual: -1 }, { recurrence: 'monthly' }, { id: 'training' }]) {
      errorOf(() => setFields(m, { costs: withCost('scale', bad) }));
    }
    assertDeepEqual(stored(m).costs, COSTS);
    const repaired = /** @type {any} */ (State.fromJSON({ ...FULL, costs: withCost('scale', { id: 'training' }) }, { repair: true }));
    assertEqual(new Set(repaired.costs.map((/** @type {any} */ c) => c.id)).size, 3);
  });

  test('a state stored before there were costs loads unchanged, with an empty list', () => {
    const { costs, ...old } = FULL;
    /** @type {string[]} */
    const repairs = [];
    const m = State.fromJSON(/** @type {any} */ ({ _schema: { name: 'benefit-tracking', version: '1.0' }, ...structuredClone(old) }),
      { repair: true, onRepair: (/** @type {string} */ f) => repairs.push(f) });
    assertDeepEqual(repairs, []);
    assertDeepEqual(stored(m), { ...old, costs });
  });

  test('the payback is derived', () => {
    assertEqual(evaluateDerived(load({ ...FULL, costs: COSTS }), {}).payback.realized.status, 'ok');
  });

  test('the summary is derived', () => {
    assertEqual(evaluateDerived(load(FULL), {}).summary.hard.realized, 23300);
  });

  test('addBooking takes the current month, then the next one, or the month given', () => {
    const m = load(FULL);
    const now = new Date();
    const id = m.addBooking({ benefitId: 'scrap' });
    assertDeepEqual(stored(m).benefits[0].bookings, [{ id, year: now.getFullYear(), month: now.getMonth() + 1, quantity: null }]);
    const other = load(withLine('scrap', { bookings: bookings([2025, 12, 5], [2025, 3, 7]) }));
    other.addBooking({ benefitId: 'scrap' });
    other.addBooking({ benefitId: 'scrap', year: 2024, month: 2 });
    assertDeepEqual(other.benefits[0].bookings.slice(2).map((/** @type {any} */ b) => [b.year, b.month]), [[2026, 1], [2024, 2]]);
  });

  test('addBooking refuses half a month, a booked month and the 121st booking', () => {
    const m = load(withLine('scrap', { bookings: bookings([2026, 1, 5]) }));
    assertEqual(errorOf(() => m.addBooking({ benefitId: 'scrap', year: 2026 })).param, 'month');
    assertEqual(errorOf(() => m.addBooking({ benefitId: 'scrap', year: 2026, month: 1 })).param, 'month');
    assertEqual(errorOf(() => m.addBooking({ benefitId: 'nope' })).param, 'benefitId');
    while (m.benefits[0].bookings.length < MAX_BOOKINGS) m.addBooking({ benefitId: 'scrap' });
    assertEqual(errorOf(() => m.addBooking({ benefitId: 'scrap' })).hintKey, 'maxBookings');
    assertEqual(/** @type {any} */ (State.schema.fields.benefits).item.shape.bookings.maxCount, MAX_BOOKINGS);
  });

  test('without its last booking the line is stored as before', () => {
    const m = load(FULL);
    const id = m.addBooking({ benefitId: 'scrap' });
    assertEqual(errorOf(() => m.removeBooking({ benefitId: 'rework', bookingId: id })).param, 'bookingId');
    m.removeBooking({ benefitId: 'scrap', bookingId: id });
    assertDeepEqual(stored(m), FULL);
  });

  test('each month once per line, on writing refused, on loading the first stays', () => {
    const twice = withLine('scrap', { bookings: bookings([2026, 1, 300], [2026, 1, 50], [2026, 2, 200]) });
    assertEqual(errorOf(() => setFields(load(FULL), { benefits: structuredClone(twice.benefits) })).invariant, 'uniqueBookings');
    const m = /** @type {any} */ (State.fromJSON(structuredClone(twice), { repair: true }));
    assertDeepEqual(m.benefits[0].bookings.map((/** @type {any} */ b) => b.quantity), [300, 200]);
    const same = withLine('scrap', { bookings: bookings([2026, 1, 300]) });
    same.benefits[1].bookings = bookings([2026, 1, 9]);
    assertEqual(load(same).benefits[1].bookings[0].quantity, 9, 'two lines may book the same month');
  });

  test('the bookings are derived; the yearly entry stays stored', () => {
    const m = load(withLine('scrap', { bookings: bookings([2026, 1, 300]) }));
    const { monthly, summary } = evaluateDerived(m, /** @type {any} */ ({}), ['monthly', 'summary']);
    assertEqual(monthly[0].perYear, 3600);
    assertEqual(summary.lines[0].realized, 9000);
    assertEqual(m.benefits[0].realizedQuantity, 3200);
    assertDeepEqual(evaluateDerived(load(FULL), /** @type {any} */ ({}), ['monthly']).monthly, []);
  });

  test('linkGoal sets and removes the goal; without one the line is stored as before', () => {
    const m = load(FULL);
    m.linkGoal({ benefitId: 'scrap', instanceId: 'pc', goalId: 'g1' });
    assertDeepEqual(stored(m).benefits[0].goal, { instanceId: 'pc', goalId: 'g1' });
    m.linkGoal({ benefitId: 'scrap', instanceId: null, goalId: null });
    assertDeepEqual(stored(m), FULL);
  });

  test('linkGoal refuses half a link and an unknown line', () => {
    const m = load(FULL);
    assertEqual(errorOf(() => m.linkGoal({ benefitId: 'scrap', instanceId: 'pc', goalId: null })).param, 'goalId');
    assertEqual(errorOf(() => m.linkGoal({ benefitId: 'nope', instanceId: 'pc', goalId: 'g1' })).param, 'benefitId');
  });

  test('the cautious value is derived and changes neither the summary nor the stored state', () => {
    const m = load(withLine('scrap', { goal: { instanceId: 'pc', goalId: 'g1' } }));
    const { cautious, summary } = evaluateDerived(m, charterSource({ pc: [GOAL] }), ['cautious', 'summary']);
    assertEqual(cautious.lines[0].amount, 3200);
    assertEqual(summary.hard.realized, 23300);
    assertTrue(!JSON.stringify(m.toJSON()).includes('[31; 36]'), 'nothing copied from the charter');
  });
});
