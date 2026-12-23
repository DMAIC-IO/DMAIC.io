/**
 * C&E matrix: taking over inputs and outputs — reading a SIPOC
 * (domain/import.js) and the command `importEntries`.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/ce-matrix/domain/model.js';
import { entriesFromSipoc, isKnown } from '../../../js/modules/ce-matrix/domain/import.js';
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

  test('isKnown ignores case, spaces and placeholders that would be replaced', () => {
    const m = new State();
    m.setInputName({ inputId: 'i1', text: 'Dough' });
    assertEqual(isKnown(m, 'inputs', ' DOUGH'), true);
    assertEqual(isKnown(m, 'inputs', 'Input 2'), false);
    assertEqual(isKnown(m, 'outputs', 'Dough'), false);
  });
});
