/** Risk register: the model — defaults, commands, limit, allowed values, invariant with repair, derived. */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { setFields } from '../../../js/core/model.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { MAX_RISKS, State } from '../../../js/modules/risk-register/domain/model.js';
import { FULL, withRisk } from './fixtures.js';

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
/** The stored risks alone. @param {any} m */
const risksOf = (m) => ({ risks: stored(m).risks });

suite('Risk register model', () => {
  test('a fresh state is empty', () => {
    const m = new State();
    assertDeepEqual(stored(m), { risks: [], handovers: [] });
    assertEqual(m.hasContent(), false);
  });

  test('addRisk appends an open risk without a rating and returns its id', () => {
    const m = new State();
    const id = m.addRisk({});
    assertDeepEqual(stored(m).risks, [
      { id, name: '', category: 'solution', probability: '', impact: '', measure: '', owner: '', status: 'open' },
    ]);
  });

  test('at the limit addRisk is refused with a hint', () => {
    const m = new State();
    for (let i = 0; i < MAX_RISKS; i++) m.addRisk({});
    assertEqual(errorOf(() => m.addRisk({})).hintKey, 'maxRisks');
    assertEqual(m.risks.length, MAX_RISKS);
    assertEqual(/** @type {any} */ (State.schema.fields.risks).maxCount, MAX_RISKS);
  });

  test('removeRisk removes the risk, an unknown id is refused', () => {
    const m = load(FULL);
    m.removeRisk({ riskId: 'drivers' });
    assertDeepEqual(m.risks.map((/** @type {any} */ r) => r.id), ['oven', 'software', 'season']);
    assertEqual(errorOf(() => m.removeRisk({ riskId: 'nope' })).param, 'riskId');
  });

  test('unknown values are refused and change nothing', () => {
    const m = load(FULL);
    for (const bad of [{ probability: 'extreme' }, { impact: 3 }, { category: 'cost' }, { status: 'done' }, { residualImpact: 'extreme' }]) {
      errorOf(() => setFields(m, { risks: withRisk('oven', bad).risks }));
    }
    assertDeepEqual(risksOf(m), FULL);
  });

  test('every risk needs an id of its own; loading repairs it', () => {
    const twice = [FULL.risks[0], { ...FULL.risks[1], id: 'oven' }, { ...FULL.risks[2], id: '' }];
    errorOf(() => setFields(load(FULL), { risks: structuredClone(twice) }));
    const m = /** @type {any} */ (State.fromJSON({ risks: structuredClone(twice) }, { repair: true }));
    assertDeepEqual(m.risks.map((/** @type {any} */ r) => r.name), twice.map((r) => r.name));
    assertTrue(new Set(m.risks.map((/** @type {any} */ r) => r.id)).size === 3, 'ids differ');
  });

  test('the state survives storing and loading', () => {
    assertDeepEqual(risksOf(load(load(FULL).toJSON())), FULL);
  });

  test('the residual rating may be missing; written, it survives loading', () => {
    assertTrue(!('residualProbability' in load(FULL).toJSON().risks[0]), 'not filled in');
    const rated = withRisk('oven', { residualProbability: 'low', residualImpact: 'medium' });
    const m = load(FULL);
    setFields(m, { risks: rated.risks });
    assertDeepEqual(risksOf(load(m.toJSON())), rated);
  });

  test('a hand-over is kept once per risk and target and goes with its risk', () => {
    const m = load(FULL);
    const mark = { riskId: 'oven', target: 'todo', instanceId: 'L', entryId: 't1', text: 'Order now' };
    m.recordHandover(mark);
    m.recordHandover({ ...mark, riskId: 'drivers' });
    m.recordHandover({ ...mark, target: 'fmea' });
    m.recordHandover({ ...mark, entryId: 't2' });
    assertDeepEqual(stored(m).handovers.map((/** @type {any} */ h) => [h.riskId, h.target, h.entryId]),
      [['drivers', 'todo', 't1'], ['oven', 'fmea', 't1'], ['oven', 'todo', 't2']]);
    m.removeRisk({ riskId: 'oven' });
    assertDeepEqual(stored(m).handovers.map((/** @type {any} */ h) => h.riskId), ['drivers']);
    assertEqual(errorOf(() => m.recordHandover(mark)).param, 'riskId');
  });

  test('writing the risks in the older form keeps the hand-overs, also of a risk that is gone', () => {
    const m = load(FULL);
    m.recordHandover({ riskId: 'oven', target: 'todo', instanceId: 'L', entryId: 't1', text: 'x' });
    setFields(m, { risks: FULL.risks.slice(1) });
    assertEqual(stored(load(m.toJSON())).handovers.length, 1);
  });

  test('the assessment is derived', () => {
    assertEqual(evaluateDerived(load(FULL), {}).assessment.showStopper, 1);
  });
});
