/**
 * C&E matrix: taking over inputs and outputs — reading a SIPOC
 * (domain/import.js) and the command `importEntries`.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/ce-matrix/domain/model.js';
import { entriesFromProcessMap, entriesFromSipoc, knownAs } from '../../../js/modules/ce-matrix/domain/import.js';
import { paretoItems } from '../../../js/modules/ce-matrix/domain/matrix.js';
import { toRows } from '../../../js/modules/ce-matrix/io/table.js';
import { toLegacyJSON } from '../../../js/modules/ce-matrix/io/tree.js';
import { setModelName } from '../../../js/core/model.js';

setModelName(State, 'ce-matrix');

const names = (/** @type {any} */ list) => list.map((/** @type {any} */ x) => x.name);
const entries = (/** @type {string[]} */ ...xs) => xs.map((name) => ({ name }));
/** The error thrown by `fn`, or null. @param {() => any} fn @returns {any} */
function thrown(fn) {
  try { fn(); } catch (e) { return e; }
  return null;
}

suite('ce-matrix: entries of a SIPOC', () => {
  test('inputs and outputs, trimmed, without blanks and repeats', () => {
    assertDeepEqual(entriesFromSipoc({
      columns: { suppliers: ['Farm'], inputs: [' Dough ', '', 'dough', 'Cheese'], process: ['Bake'], outputs: ['Pizza'], customers: ['Guest'] },
    }), { inputs: entries('Dough', 'Cheese'), outputs: entries('Pizza') });
  });

  test('an unreadable SIPOC has no entries', () => {
    for (const read of [null, {}, { columns: { inputs: 'x', outputs: [1, null] } }]) {
      assertDeepEqual(entriesFromSipoc(read), { inputs: [], outputs: [] });
    }
  });
});

suite('ce-matrix: importEntries', () => {
  test('replaces unused placeholders and returns the number of entries', () => {
    const m = new State();
    assertEqual(m.importEntries({ inputs: entries('Dough', 'Cheese'), outputs: entries('Pizza') }), 3);
    assertDeepEqual(names(m.inputs), ['Dough', 'Cheese']);
    assertDeepEqual(m.outputs.map((o) => [o.name, o.weight]), [['Pizza', 1]]);
    assertEqual(new Set([...m.inputs, ...m.outputs].map((x) => x.id)).size, 3);
  });

  test('an axis without entries stays as it is', () => {
    const m = new State();
    m.importEntries({ inputs: entries('Dough'), outputs: [] });
    assertDeepEqual(names(m.outputs), ['Output 1', 'Output 2', 'Output 3']);
  });

  test('keeps named, rated and weighted rows with their ratings', () => {
    const m = new State();
    m.setInputName({ inputId: 'i1', text: 'Oven' });
    m.setScore({ inputId: 'i2', outputId: 'o1', value: 9 });
    m.setWeight({ outputId: 'o2', value: 5 });
    m.importEntries({ inputs: entries('Dough'), outputs: entries('Pizza') });
    assertDeepEqual(names(m.inputs), ['Oven', 'Input 2', 'Dough']);
    assertDeepEqual(names(m.outputs), ['Output 1', 'Output 2', 'Pizza']);
    assertDeepEqual(m.scores, { 'i2:o1': 9 });
  });

  test('rejects a known, repeated or blank name and changes nothing', () => {
    const m = new State();
    m.setInputName({ inputId: 'i1', text: 'Dough' });
    const before = JSON.stringify(m.toJSON());
    for (const inputs of [entries('Cheese', ' dough '), entries('Ham', 'ham')]) {
      assertEqual(thrown(() => m.importEntries({ inputs, outputs: [] }))?.hintKey, 'entryKnown');
    }
    assertTrue(thrown(() => m.importEntries({ inputs: entries(' '), outputs: [] })) !== null, 'blank');
    assertEqual(JSON.stringify(m.toJSON()), before);
  });

  test('knownAs ignores case, spaces and placeholders that would be replaced', () => {
    const m = new State();
    m.setInputName({ inputId: 'i1', text: 'Dough' });
    assertEqual(knownAs(m, 'inputs', { name: ' DOUGH' }), 'same');
    assertEqual(knownAs(m, 'inputs', { name: 'Dough', step: '01 Knead' }), 'name');
    assertEqual(knownAs(m, 'inputs', { name: 'Input 2' }), null);
    assertEqual(knownAs(m, 'outputs', { name: 'Dough' }), null);
  });
});

suite('ce-matrix: process map and process step', () => {
  const MAP = {
    steps: [
      { title: ' Knead ', inputs: [{ name: 'Flour' }, { name: 'Heat' }, { name: '' }], outputs: [{ name: 'Dough' }] },
      { title: '', inputs: [{ name: 'heat' }], outputs: [{ name: 'dough' }, { name: 'Pizza' }] },
    ],
  };

  test('inputs carry number and title of their step, outputs come once', () => {
    assertDeepEqual(entriesFromProcessMap(MAP), {
      inputs: [{ name: 'Flour', step: '01 Knead' }, { name: 'Heat', step: '01 Knead' }, { name: 'heat', step: '02' }],
      outputs: entries('Dough', 'Pizza'),
    });
    for (const read of [null, {}, { steps: [null, { title: 1, inputs: 'x' }] }]) {
      assertDeepEqual(entriesFromProcessMap(read), { inputs: [], outputs: [] });
    }
  });

  test('the same input of two steps becomes two rows, a repeated pair is rejected', () => {
    const m = new State();
    m.importEntries(entriesFromProcessMap(MAP));
    assertDeepEqual(m.inputs.map((i) => [i.name, i.step]), [['Flour', '01 Knead'], ['Heat', '01 Knead'], ['heat', '02']]);
    assertEqual(thrown(() => m.importEntries({ inputs: [{ name: 'flour', step: '01 KNEAD' }], outputs: [] }))?.hintKey, 'entryKnown');
  });

  test('step number in the Pareto chart, step in CSV and JSON; without steps both stay as before', () => {
    const m = new State();
    const t = (/** @type {string} */ k) => k;
    assertEqual('steps' in toLegacyJSON(m), false);
    assertEqual(toRows(m, t)[1].length, 5);
    m.setInputStep({ inputId: 'i1', text: '01 Knead' });
    m.setInputStep({ inputId: 'i2', text: 'Bake' });
    assertDeepEqual(paretoItems(m).map((x) => x.name), ['01 Input 1', 'Bake Input 2', 'Input 3']);
    assertDeepEqual(toRows(m, t).map((r) => r[0]), ['', 'step', '01 Knead', 'Bake', '', '']);
    assertDeepEqual(toLegacyJSON(m).steps, ['01 Knead', 'Bake', '']);
    m.setInputStep({ inputId: 'i1', text: '' });
    assertEqual('step' in m.inputs[0], false);
  });

  test('a stored state of version 1.0 loads unchanged', () => {
    const { _schema, ...old } = JSON.parse(JSON.stringify(new State().toJSON()));
    const m = State.fromJSON({ _schema: { name: 'ce-matrix', version: '1.0' }, ...old });
    assertDeepEqual(JSON.parse(JSON.stringify(m.toJSON())), { _schema, ...old });
    assertEqual(_schema.version, '1.1');
  });
});
