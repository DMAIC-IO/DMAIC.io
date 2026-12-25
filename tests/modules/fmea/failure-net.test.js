/**
 * FMEA failure net: effect and cause of a risk linked to the functions of the
 * level above and below (domain/structure.js, domain/model.js), what happens to
 * a link when its target is deleted or moved, and the two export columns.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/fmea/domain/model.js';
import { neighbourFunctions } from '../../../js/modules/fmea/domain/structure.js';
import { toRows } from '../../../js/modules/fmea/io/table.js';
import { evaluateDerived } from '../../../js/core/derived.js';

const plain = (v) => JSON.parse(JSON.stringify(v));
const derived = (m) => plain(evaluateDerived(m, /** @type {any} */ (undefined)));
/** @param {() => unknown} fn @returns {any} the thrown error, else null */
const thrown = (fn) => { try { fn(); } catch (e) { return e; } return null; };
const RISK = (over = {}) => ({ id: 'r1', step: 'Mix', failureMode: 'Too dry', effect: 'Hard crust', cause: 'Dosing', prevention: '', control: '',
  specialChar: '', justification: '', sev: 8, occ: 5, det: 6, actions: [], ...over });
const FN = (id) => ({ id, text: id, requirement: '' });
const EL = (id, parentId = '', functions = []) => ({ id, name: id.toUpperCase(), parentId, functions });
/** Line (fl) > Mix (fm) > Pump (fp1, fp2), Scale (fs); Line > Bake (fb). */
const TREE = [EL('line', '', [FN('fl')]), EL('mix', 'line', [FN('fm')]), EL('pump', 'mix', [FN('fp1'), FN('fp2')]),
  EL('scale', 'mix', [FN('fs')]), EL('bake', 'line', [FN('fb')])];
const LINKED = { functionId: 'fm', effectFunctionId: 'fl', causeFunctionId: 'fp2' };
const saved = (over = {}) => ({ _schema: { name: 'fmea', version: '1.1' }, method: 'ap', fmeaType: 'process', risks: [RISK()], elements: TREE, scales: {}, collapsed: [], ...over });
const load = (over = {}) => State.fromJSON(saved(over));
const links = (m) => m.risks.map((r) => [r.functionId, r.effectFunctionId, r.causeFunctionId]);

suite('fmea failure net: helpers', () => {
  test('above are the functions of the parent, below those of all direct children', () => {
    const ids = (id) => { const n = neighbourFunctions(TREE, id); return [n.above.map((x) => x.fn.id), n.below.map((x) => x.fn.id)]; };
    assertDeepEqual(ids('fm'), [['fl'], ['fp1', 'fp2', 'fs']]);
    assertDeepEqual(ids('fl'), [[], ['fm', 'fb']]);
    assertDeepEqual(ids('fs'), [['fm'], []]);
    assertDeepEqual(ids(''), [[], []]);
    assertDeepEqual(ids('gone'), [[], []]);
  });
});

suite('fmea failure net: model', () => {
  test('link effect and cause; everything else on the risk stays', () => {
    const m = load({ risks: [RISK({ functionId: 'fm' })] });
    m.setRiskValue({ riskId: 'r1', field: 'effectFunctionId', value: 'fl' });
    m.setRiskValue({ riskId: 'r1', field: 'causeFunctionId', value: 'fp2' });
    assertDeepEqual(plain(m.risks[0]), RISK(LINKED));
    assertDeepEqual(derived(m).failureNet, [{ riskId: 'r1', effectFits: true, causeFits: true }]);
    m.setRiskValue({ riskId: 'r1', field: 'effectFunctionId', value: '' });
    assertDeepEqual(derived(m).failureNet, [{ riskId: 'r1', effectFits: null, causeFits: true }]);
  });
  test('only functions of the right level are accepted, and none without an own function', () => {
    const m = load({ risks: [RISK({ functionId: 'fm' }), RISK({ id: 'r2' })] });
    const before = plain(m.toJSON());
    for (const [riskId, field, value] of [['r1', 'effectFunctionId', 'fp1'], ['r1', 'effectFunctionId', 'fm'], ['r1', 'causeFunctionId', 'fl'],
      ['r1', 'causeFunctionId', 'fb'], ['r1', 'causeFunctionId', 'gone'], ['r1', 'effectFunctionId', null], ['r2', 'effectFunctionId', 'fl']]) {
      assertTrue(thrown(() => m.setRiskValue({ riskId, field, value })) !== null, `${riskId} ${field} ${value}`);
    }
    assertDeepEqual(plain(m.toJSON()), before);
  });
  test('deleting a linked function or element clears only that link', () => {
    const m = load({ risks: [RISK(LINKED)] });
    m.removeFunction({ functionId: 'fp2' });
    assertDeepEqual(links(m), [['fm', 'fl', '']]);
    m.removeElement({ elementId: 'mix' });
    assertDeepEqual(links(m), [['', 'fl', '']]);
    assertEqual(m.risks[0].cause, 'Dosing');
  });
  test('another own function keeps the links and reports that they do not fit; the same value may be set again', () => {
    const m = load({ risks: [RISK(LINKED)] });
    m.setRiskValue({ riskId: 'r1', field: 'functionId', value: 'fs' });
    assertDeepEqual(links(m), [['fs', 'fl', 'fp2']]);
    assertDeepEqual(derived(m).failureNet, [{ riskId: 'r1', effectFits: false, causeFits: false }]);
    m.setRiskValue({ riskId: 'r1', field: 'causeFunctionId', value: 'fp2' });
    const json = plain(m.toJSON());
    assertDeepEqual(plain(State.fromJSON(plain(json)).toJSON()), json);
  });
  test('a dead link is rejected on writing and cleared on loading, the risk stays', () => {
    const m = load();
    for (const key of ['effectFunctionId', 'causeFunctionId']) {
      assertEqual(thrown(() => { m.risks = [RISK({ [key]: 'gone' })]; })?.invariant, 'riskFunctions');
    }
    const repaired = State.fromJSON(saved({ risks: [RISK({ ...LINKED, effectFunctionId: 'gone' })] }), { repair: true });
    assertDeepEqual(links(repaired), [['fm', '', 'fp2']]);
  });
  test('risks without links are stored as before, and no rating depends on a link', () => {
    const m = load();
    m.addRisk({ functionId: 'fm' });
    for (const r of plain(m.risks)) assertTrue(!('effectFunctionId' in r) && !('causeFunctionId' in r), r.id);
    const { failureNet: none, ...without } = derived(load({ risks: [RISK({ functionId: 'fm' })] }));
    const { failureNet, ...linked } = derived(load({ risks: [RISK(LINKED)] }));
    assertDeepEqual(linked, without);
    assertDeepEqual([none, failureNet.length], [[], 1]);
  });
});

suite('fmea failure net: export', () => {
  const T = (/** @type {string} */ k) => k;
  for (const fmeaType of ['process', 'msr']) {
    test(`${fmeaType}: two columns after the requirement, only if a risk has a link`, () => {
      const risks = [RISK(LINKED), RISK({ id: 'r2', functionId: 'fm' })];
      const rows = toRows(load({ fmeaType, risks }), T);
      assertDeepEqual(rows[0].slice(2, 8), ['element', 'elementFunction', 'requirement', 'functionAbove', 'functionBelow', 'failureMode']);
      assertDeepEqual(rows.slice(1).map((r) => r.slice(5, 7)), [['LINE: fl', 'PUMP: fp2'], ['', '']]);
      const without = toRows(load({ fmeaType, risks: risks.map((r) => RISK({ id: r.id, functionId: 'fm' })) }), T);
      assertDeepEqual(rows.map((r) => [...r.slice(0, 5), ...r.slice(7)]), without);
    });
  }
});
