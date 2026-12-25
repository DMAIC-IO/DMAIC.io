/**
 * Transformation "shift": rows stay aligned, also across empty and
 * non-numeric cells; stored projects and calls without the new field stay valid.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { State, sourceCells } from '../../../js/modules/data-transformation/domain/model.js';
import { shiftValues, analyzeShift } from '../../../js/modules/data-transformation/domain/shift.js';
import { toRows, exportText } from '../../../js/modules/data-transformation/io/export.js';
import { shiftTable } from '../../../js/modules/data-transformation/domain/tables.js';
import { shiftView } from '../../../js/modules/data-transformation/viewmodel/present.js';
import { setModelName, setFields } from '../../../js/core/model.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { storedSource } from '../../helpers/stored-source.js';

setModelName(State, 'data-transformation');
const plain = (v) => JSON.parse(JSON.stringify(v));
/** @param {() => any} fn @returns {any} */
function thrown(fn) {
  try { fn(); } catch (e) { return e; }
  return null;
}

suite('data-transformation shift — values', () => {
  test('down, up and 0 keep the length', () => {
    assertDeepEqual(shiftValues([1, 2, 3, 4], 1), [null, 1, 2, 3]);
    assertDeepEqual(shiftValues([1, 2, 3, 4], -2), [3, 4, null, null]);
    assertDeepEqual(shiftValues([1, 2, 3, 4], 0), [1, 2, 3, 4]);
    assertDeepEqual(shiftValues([1, 2], 5), [null, null]);
    assertDeepEqual(shiftValues([1, 2], -5), [null, null]);
  });

  test('empty cells keep their row', () => {
    assertDeepEqual(shiftValues([1, null, 3, 4], 1), [null, 1, null, 3]);
  });

  test('sourceCells: one entry per row up to the last number, text is empty', () => {
    const src = storedSource({ w1: { sheets: [{ id: 's1', name: 'S', state: { columns: [
      { id: 'c1', name: 'A', type: 'numeric', values: [-1, '2,5', null, 'x', 3, null, ''] },
    ] } }] } });
    const ref = { instanceId: 'w1', sheetId: 's1', columnId: 'c1' };
    assertDeepEqual(sourceCells(src, ref), [-1, 2.5, null, null, 3]);
    assertDeepEqual(sourceCells(src, null), []);
  });
});

suite('data-transformation shift — calculation', () => {
  test('result names the rows and describes the remaining values', () => {
    const out = analyzeShift([1, null, 3, 4], 1);
    assertDeepEqual(out.transformed, [null, 1, null, 3]);
    assertEqual(out.result.transform, 'shift');
    assertDeepEqual(out.result.params, { rows: 1 });
    assertEqual(out.result.n, 3);
    assertEqual(out.result.original.max, 4);
    assertEqual(out.result.transformed.max, 3);
  });

  test('below three values null, nothing left is an error', () => {
    assertEqual(analyzeShift([1, null, 2], 1), null);
    const e = thrown(() => analyzeShift([1, 2, 3], -3));
    assertEqual(e.message, 'errShiftTooFar');
    assertDeepEqual(e.params, { n: 3 });
  });

  test('export and clipboard keep the empty rows', () => {
    assertDeepEqual(toRows([1, 2, 3], [null, 1, 2], ['a', 'b']), [['a', 'b'], [1, null], [2, 1], [3, 2]]);
    assertEqual(exportText([null, 1, null, 3]), '\n1\n\n3');
  });

  test('table export has every row', () => {
    assertDeepEqual(shiftTable({ original: [1, null, 3], transformed: [null, 1, null] }, (k) => k)?.rows, [[1, 1, null], [2, null, 1], [3, 3, null]]);
  });

  test('preview: sentence with the dropped values and the first ten rows', () => {
    const t = (k, p) => `${k}${p ? JSON.stringify(p) : ''}`;
    const orig = Array.from({ length: 12 }, (_, i) => i + 0.5);
    const v = shiftView({ original: orig, transformed: shiftValues(orig, 2) }, 2, 'de', t);
    assertEqual(v.text, 'shiftedDown{"rows":"2","dropped":"2"}');
    assertEqual(v.rows.length, 10);
    assertDeepEqual(v.rows[0], { row: 1, orig: '0,5', shifted: '' });
    assertDeepEqual(v.rows[2], { row: 3, orig: '2,5', shifted: '0,5' });
    assertEqual(shiftView({ original: orig, transformed: shiftValues(orig, -1) }, -1, 'de', t).text, 'shiftedUp{"rows":"1","dropped":"1"}');
    assertEqual(shiftView({ original: orig, transformed: orig }, 0, 'de', t).text, 'shiftedNone');
  });
});

suite('data-transformation shift — model', () => {
  test('default one row down; integers only', () => {
    const m = new State();
    assertEqual(m.shiftRows, 1);
    setFields(m, { currentTF: 'shift', shiftRows: -3 });
    assertDeepEqual(evaluateDerived(m, storedSource({})).activeParams, ['shiftRows']);
    assertEqual(m.hasContent(), true);
    assertTrue(thrown(() => setFields(m, { shiftRows: 1.5 })) !== null);
  });

  test('a stored project and a params call without the new field stay valid', () => {
    const old = plain(new State().toJSON());
    delete old.shiftRows;
    const m = State.fromJSON(old);
    assertEqual(m.shiftRows, 1);
    assertEqual(m.hasContent(), false);
    setFields(m, { params: {
      boxcox: { lambda: 1 }, yeojohnson: { lambda: null },
      johnson_su: { gamma: null, delta: null, xi: null, lambdaJ: null },
      johnson_sb: { gamma: null, delta: null, xi: null, lambdaJ: null },
    } });
    assertEqual(m.params.boxcox.lambda, 1);
  });

  test('all fields in the form of 2.12.0: accepted, the shift keeps its default and survives a reload', () => {
    const params = {
      boxcox: { lambda: 0.5 }, yeojohnson: { lambda: null },
      johnson_su: { gamma: null, delta: null, xi: null, lambdaJ: null },
      johnson_sb: { gamma: null, delta: null, xi: null, lambdaJ: null },
    };
    const call = {
      currentTF: 'yeojohnson', columnRef: { instanceId: 'w1', sheetId: 's1', columnId: 'c1' }, params,
      histOrigEdits: {}, histTransEdits: {}, ppOrigEdits: {}, ppTransEdits: {},
    };
    const m = new State();
    setFields(m, call);
    const saved = plain(m.toJSON());
    assertDeepEqual(saved.params, params);
    assertEqual(saved.currentTF, 'yeojohnson');
    assertEqual(m.shiftRows, 1);
    assertDeepEqual(plain(State.fromJSON(saved).toJSON()), saved);
  });
});
