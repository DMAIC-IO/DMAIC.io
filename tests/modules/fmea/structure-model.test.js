/**
 * FMEA structure and function analysis: the tree helpers (domain/structure.js),
 * the fields, invariants and commands of the model, and that nothing changes
 * for an FMEA without elements.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/fmea/domain/model.js';
import { structureRows, functionList } from '../../../js/modules/fmea/domain/structure.js';
import { evaluateDerived } from '../../../js/core/derived.js';

const plain = (v) => JSON.parse(JSON.stringify(v));
const derived = (m) => plain(evaluateDerived(m, /** @type {any} */ (undefined)));
/** @param {() => unknown} fn @returns {any} the thrown error, else null */
const thrown = (fn) => { try { fn(); } catch (e) { return e; } return null; };
/** A risk as an agent of 2.13.0 writes it: without functionId. */
const RISK = (over = {}) => ({ id: 'r1', step: 'Mix', failureMode: 'Too dry', effect: '', cause: '', prevention: '', control: '',
  specialChar: '', justification: '', sev: 8, occ: 5, det: 6, actions: [], ...over });
const FN = (id, over = {}) => ({ id, text: id, requirement: '', ...over });
const EL = (id, parentId = '', functions = []) => ({ id, name: id.toUpperCase(), parentId, functions });
const saved = (over = {}) => ({ _schema: { name: 'fmea', version: '1.1' }, method: 'ap', fmeaType: 'process', risks: [], scales: {}, collapsed: [], ...over });
/** Line > (Mix > Dose), Bake; Dose has two functions, Bake one. */
const TREE = [EL('line'), EL('dose', 'mix', [FN('f1'), FN('f2')]), EL('mix', 'line'), EL('bake', 'line', [FN('f3')])];

suite('fmea structure: helpers', () => {
  test('rows are depth first, siblings in list order, with level and path', () => {
    assertDeepEqual(structureRows(TREE).map((r) => [r.element.id, r.level, r.path]), [
      ['line', 0, ['LINE']], ['mix', 1, ['LINE', 'MIX']], ['dose', 2, ['LINE', 'MIX', 'DOSE']], ['bake', 1, ['LINE', 'BAKE']]]);
    assertDeepEqual(structureRows([]), []);
  });
  test('rows know whether an element can move among its siblings', () => {
    assertDeepEqual(structureRows(TREE).map((r) => [r.isFirst, r.isLast]), [[true, true], [true, false], [true, true], [false, true]]);
  });
  test('the function list follows the rows', () => {
    assertDeepEqual(functionList(TREE).map((x) => [x.fn.id, x.element.id]), [['f1', 'dose'], ['f2', 'dose'], ['f3', 'bake']]);
  });
});

suite('fmea structure: commands', () => {
  test('build elements, sub-elements and functions', () => {
    const m = new State();
    const line = m.addElement({});
    const mix = m.addElement({ parentId: line });
    m.setElementName({ elementId: mix, name: 'Mixing' });
    const fn = m.addFunction({ elementId: mix });
    m.setFunctionValue({ functionId: fn, field: 'text', value: 'Knead the dough' });
    m.setFunctionValue({ functionId: fn, field: 'requirement', value: '24 °C ± 1' });
    assertDeepEqual(plain(m.elements), [{ id: line, name: '', parentId: '', functions: [] },
      { id: mix, name: 'Mixing', parentId: line, functions: [{ id: fn, text: 'Knead the dough', requirement: '24 °C ± 1' }] }]);
    const j = plain(m.toJSON());
    assertDeepEqual(plain(State.fromJSON(plain(j)).toJSON()), j);
  });
  test('a risk from a function is linked and takes the element name as its step', () => {
    const m = State.fromJSON(saved({ elements: TREE }));
    const id = m.addRisk({ functionId: 'f3' });
    assertDeepEqual([m.risks[0].id, m.risks[0].functionId, m.risks[0].step], [id, 'f3', 'BAKE']);
    m.setElementName({ elementId: 'bake', name: 'Oven' });
    assertEqual(m.risks[0].step, 'BAKE');
  });
  test('link and unlink an existing risk; its other fields stay', () => {
    const m = State.fromJSON(saved({ elements: TREE, risks: [RISK()] }));
    m.setRiskValue({ riskId: 'r1', field: 'functionId', value: 'f1' });
    assertDeepEqual(plain(m.risks[0]), { ...RISK(), functionId: 'f1' });
    m.setRiskValue({ riskId: 'r1', field: 'functionId', value: '' });
    assertDeepEqual(plain(m.risks[0]), { ...RISK(), functionId: '' });
  });
  test('move among siblings, no effect at the ends', () => {
    const m = State.fromJSON(saved({ elements: TREE }));
    const order = () => structureRows(m.elements).map((r) => r.element.id);
    m.moveElement({ elementId: 'bake', direction: 'up' });
    assertDeepEqual(order(), ['line', 'bake', 'mix', 'dose']);
    m.moveElement({ elementId: 'bake', direction: 'up' });
    assertDeepEqual(order(), ['line', 'bake', 'mix', 'dose']);
    m.moveElement({ elementId: 'bake', direction: 'down' });
    assertDeepEqual(order(), ['line', 'mix', 'dose', 'bake']);
  });
  test('removing an element takes everything below it; risks stay without a link', () => {
    const m = State.fromJSON(saved({ elements: TREE, risks: [RISK({ functionId: 'f1' }), RISK({ id: 'r2', functionId: 'f3' })] }));
    m.removeElement({ elementId: 'mix' });
    assertDeepEqual(m.elements.map((e) => e.id), ['line', 'bake']);
    assertDeepEqual(m.risks.map((r) => [r.id, r.functionId]), [['r1', ''], ['r2', 'f3']]);
    m.removeFunction({ functionId: 'f3' });
    assertDeepEqual(plain(m.elements[1].functions), []);
    assertDeepEqual(m.risks.map((r) => r.functionId), ['', '']);
  });
  test('the question before deleting names what goes with the element', () => {
    const m = State.fromJSON(saved({ elements: [...TREE, EL('empty')] }));
    const { confirm } = State.schema.commands.removeElement;
    assertDeepEqual(confirm.call(m, { elementId: 'mix' }), { key: 'confirm.removeElement' });
    assertEqual(confirm.call(m, { elementId: 'empty' }), null);
  });
  test('unknown ids, fields and directions are rejected and nothing is written', () => {
    const m = State.fromJSON(saved({ elements: TREE, risks: [RISK()] }));
    const before = plain(m.toJSON());
    for (const fn of [
      () => m.addElement({ parentId: 'x' }), () => m.removeElement({ elementId: 'x' }), () => m.setElementName({ elementId: 'x', name: '' }),
      () => m.moveElement({ elementId: 'mix', direction: 'left' }), () => m.addFunction({ elementId: 'x' }), () => m.removeFunction({ functionId: 'x' }),
      () => m.setFunctionValue({ functionId: 'f1', field: 'id', value: 'y' }), () => m.setFunctionValue({ functionId: 'x', field: 'text', value: 'y' }),
      () => m.addRisk({ functionId: 'x' }), () => m.setRiskValue({ riskId: 'r1', field: 'functionId', value: 'x' }),
      () => m.setRiskValue({ riskId: 'r1', field: 'functionId', value: null }),
    ]) assertTrue(thrown(fn) !== null, String(fn));
    assertDeepEqual(plain(m.toJSON()), before);
  });
});

suite('fmea structure: invariants and repair', () => {
  test('writing a broken structure or a dead link is rejected', () => {
    const m = State.fromJSON(saved({ elements: TREE, risks: [RISK({ functionId: 'f1' })] }));
    const before = plain(m.toJSON());
    const cases = {
      elementTree: () => { m.elements = [...plain(TREE), EL('z', 'nowhere')]; },
      structureIds: () => { m.elements = [...plain(TREE), EL('line')]; },
      riskFunctions: () => { m.elements = []; },
    };
    for (const [name, fn] of Object.entries(cases)) assertEqual(thrown(fn)?.invariant, name);
    assertTrue(thrown(() => { m.risks = [RISK({ functionId: 'gone' })]; }) !== null);
    assertDeepEqual(plain(m.toJSON()), before);
  });
  test('loading a damaged structure drops no element and no risk', () => {
    const m = State.fromJSON(saved({
      elements: [EL('a', 'b', [FN('f1'), FN('f1')]), EL('b', 'a'), EL('c', 'nowhere'), EL('c'), EL('self', 'self')],
      risks: [RISK({ functionId: 'gone' }), RISK({ id: 'r2', functionId: 'f1' })] }), { repair: true });
    assertEqual(m.elements.length, 5);
    assertEqual(structureRows(m.elements).length, 5);
    assertEqual(new Set(m.elements.map((e) => e.id)).size, 5);
    assertEqual(new Set(functionList(m.elements).map((x) => x.fn.id)).size, 2);
    assertDeepEqual(m.risks.map((r) => [r.id, r.functionId, r.failureMode]), [['r1', '', 'Too dry'], ['r2', 'f1', 'Too dry']]);
  });
});

suite('fmea structure: without elements nothing changes', () => {
  test('a saved FMEA loads as it was, with an empty structure', () => {
    const j = plain(State.fromJSON(saved({ risks: [RISK()] })).toJSON());
    assertDeepEqual(j.elements, []);
    assertDeepEqual(j.risks, [RISK()]);
    assertEqual(j._schema.version, '1.1');
  });
  test('the calls of 2.13.0 stay valid and write no functionId', () => {
    const m = new State();
    m.addRisk({});
    assertTrue(!Object.hasOwn(plain(m.risks[0]), 'functionId'));
    m.risks = [RISK()];
    assertDeepEqual(plain(m.risks), [RISK()]);
  });
  test('ratings, key figures and burndown do not depend on the structure', () => {
    const risks = [RISK(), RISK({ id: 'r2', sev: 3 })];
    const { functionCoverage: none, ...without } = derived(State.fromJSON(saved({ risks })));
    const { functionCoverage, ...withTree } = derived(State.fromJSON(saved({ elements: TREE, risks: risks.map((r) => ({ ...r, functionId: 'f2' })) })));
    assertDeepEqual(withTree, without);
    assertDeepEqual(none, []);
    assertDeepEqual(functionCoverage, [{ functionId: 'f1', elementId: 'dose', risks: 0 },
      { functionId: 'f2', elementId: 'dose', risks: 2 }, { functionId: 'f3', elementId: 'bake', risks: 0 }]);
  });
});
