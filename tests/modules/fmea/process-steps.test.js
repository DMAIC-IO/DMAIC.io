/**
 * FMEA: process steps of a SIPOC or a process map as structure elements
 * (domain/process-steps.js) and the command addProcessSteps.
 */
import { suite, test, assertDeepEqual, assertEqual, assertTrue } from '../../test-utils.js';
import { stepsFrom } from '../../../js/modules/fmea/domain/process-steps.js';
import { structureRows } from '../../../js/modules/fmea/domain/structure.js';
import { State } from '../../../js/modules/fmea/domain/model.js';

const plain = (v) => JSON.parse(JSON.stringify(v));
const thrown = (fn) => { try { fn(); } catch (e) { return e; } return null; };
const EL = (id, name, parentId = '', functions = []) => ({ id, name, parentId, functions });
const model = (elements = [], risks = []) => State.fromJSON({ _schema: { name: 'fmea', version: '1.1' }, method: 'ap', fmeaType: 'process', risks, elements, scales: {}, collapsed: [] });
const tree = (m) => structureRows(m.elements).map((r) => '  '.repeat(r.level) + r.element.name);

suite('fmea process steps: reading the source', () => {
  test('SIPOC: the column Process in order, on one line, without empty entries', () => {
    const read = { columns: { suppliers: ['Farm'], process: ['Take order', '  ', ' Bake\n pizza '], outputs: ['Pizza'] } };
    assertDeepEqual(stepsFrom('sipoc', read), [{ name: 'Take order' }, { name: 'Bake pizza' }]);
  });
  test('process map: steps with substeps, no rework loop; substeps of a nameless step become steps', () => {
    const read = { steps: [
      { title: 'Bake', substeps: [{ title: 'Preheat' }, { title: '' }], loop: { steps: [{ title: 'Bake again' }] } },
      { title: ' ', substeps: [{ title: 'Cut' }] }, { title: 'Pack', substeps: [] }] };
    assertDeepEqual(stepsFrom('process-map', read), [{ name: 'Bake', substeps: ['Preheat'] }, { name: 'Cut' }, { name: 'Pack', substeps: [] }]);
  });
  test('a source without steps gives none', () => {
    for (const id of ['sipoc', 'process-map']) for (const read of [null, {}, { columns: {}, steps: 'x' }]) assertDeepEqual(stepsFrom(id, read), []);
  });
});

suite('fmea process steps: addProcessSteps', () => {
  const STEPS = [{ name: 'Mix' }, { name: 'Bake', substeps: ['Preheat', 'Check'] }, { name: 'Pack', substeps: ['Check'] }];
  test('steps go to the top level, substeps below their step; the ids come back in order', () => {
    const m = model();
    const ids = m.addProcessSteps({ steps: STEPS });
    assertDeepEqual(tree(m), ['Mix', 'Bake', '  Preheat', '  Check', 'Pack', '  Check']);
    assertDeepEqual(plain(ids), m.elements.map((e) => e.id));
    assertEqual(new Set(ids).size, 6);
  });
  test('a second run adds nothing and does not write', () => {
    const m = model();
    m.addProcessSteps({ steps: STEPS });
    const before = m.elements;
    assertDeepEqual(plain(m.addProcessSteps({ steps: STEPS })), []);
    assertTrue(m.elements === before, 'same list');
  });
  test('existing elements keep id, name, place, functions and risks; a step below a line is found', () => {
    const fn = { id: 'f1', text: 'Hold the heat', requirement: '280 °C' };
    const elements = [EL('line', 'Pizza line'), EL('oven', ' bake', 'line', [fn])];
    const risk = { id: 'r1', step: 'Bake', failureMode: '', effect: '', cause: '', prevention: '', control: '', specialChar: '', justification: '',
      sev: 8, occ: 5, det: 7, actions: [], functionId: 'f1' };
    const m = model(elements, [risk]);
    m.addProcessSteps({ steps: STEPS });
    assertDeepEqual(plain(m.elements).slice(0, 2), elements);
    assertEqual(m.risks[0].functionId, 'f1');
    assertDeepEqual(tree(m), ['Pizza line', '   bake', '    Preheat', '    Check', 'Mix', 'Pack', '  Check']);
  });
  test('a step named like a substep before it is still a step; the same step twice is one element', () => {
    const m = model();
    m.addProcessSteps({ steps: [{ name: 'Bake', substeps: ['Check'] }, { name: 'Check' }, { name: 'BAKE', substeps: ['check', 'Cool'] }] });
    assertDeepEqual(tree(m), ['Bake', '  Check', '  Cool', 'Check']);
    assertDeepEqual(plain(m.addProcessSteps({ steps: [{ name: 'Check', substeps: ['Look'] }] })).length, 1);
    assertDeepEqual(tree(m), ['Bake', '  Check', '  Cool', 'Check', '  Look']);
  });
  test('an empty name is rejected and nothing is written', () => {
    const m = model();
    assertTrue(thrown(() => m.addProcessSteps({ steps: [{ name: 'Mix' }, { name: ' ' }] })) !== null, 'step');
    assertTrue(thrown(() => m.addProcessSteps({ steps: [{ name: 'Mix', substeps: [''] }] })) !== null, 'substep');
    assertEqual(m.elements.length, 0);
  });
});
