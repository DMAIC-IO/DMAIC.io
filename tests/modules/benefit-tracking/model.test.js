/** Benefit tracking: the model — defaults, commands, limit, ranges, invariant with repair, derived. */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { setFields } from '../../../js/core/model.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { MAX_BENEFITS, State } from '../../../js/modules/benefit-tracking/domain/model.js';
import { FULL, withLine } from './fixtures.js';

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
    assertDeepEqual(stored(m), { currency: 'EUR', benefits: [] });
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

  test('the summary is derived', () => {
    assertEqual(evaluateDerived(load(FULL), {}).summary.hard.realized, 23300);
  });
});
