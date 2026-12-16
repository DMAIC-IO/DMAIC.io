/**
 * Row ids of a table (core/table-data.js `rowIds`, core/model.js table check,
 * core/datagrid/table/ops.js): one id per row, parallel to the rows, or `null`.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertTrue } from '../test-utils.js';
import { TableData } from '../../js/core/table-data.js';
import { defineModel, table, copyValue } from '../../js/core/model.js';
import { insertRows, deleteRows, moveRowData, applyPermutation } from '../../js/core/datagrid/table/ops.js';

const M = defineModel({ fields: { t: table() } });

/** @returns {TableData} 4 rows with ids r0…r3 */
const mk = () => TableData.fromJSON({ rowCount: 4, columns: [[1, 2, 3, 4]], rowIds: ['r0', 'r1', 'r2', 'r3'] });

suite('TableData rowIds', () => {
  test('without ids rowIds is null and toJSON has no rowIds key', () => {
    const t = TableData.fromJSON({ rowCount: 2, columns: [[1, 2]] });
    assertEqual(t.rowIds, null);
    assertEqual(Object.hasOwn(t.toJSON(), 'rowIds'), false);
  });

  test('fromJSON copies the ids, toJSON writes a copy', () => {
    const json = { rowCount: 2, columns: [[1, 2]], rowIds: ['a', 'b'] };
    const t = TableData.fromJSON(json);
    t.rowIds[0] = 'x';
    assertDeepEqual(json.rowIds, ['a', 'b']);
    const out = t.toJSON();
    out.rowIds[1] = 'y';
    assertDeepEqual(t.rowIds, ['x', 'b']);
  });

  test('copyValue copies the ids', () => {
    const t = mk();
    const c = copyValue(t);
    c.rowIds[0] = 'z';
    assertEqual(t.rowIds[0], 'r0');
  });
});

suite('table() check with rowIds', () => {
  test('valid ids load', () => {
    const m = M.fromJSON({ t: { rowCount: 2, columns: [[1, 2]], rowIds: ['a', 'b'] } });
    assertDeepEqual(m.t.rowIds, ['a', 'b']);
    assertDeepEqual(m.toJSON().t.rowIds, ['a', 'b']);
  });

  test('ids of the wrong length, duplicate or empty are rejected without repair', () => {
    for (const rowIds of [['a'], ['a', 'a'], ['a', ''], ['a', 3]]) {
      assertThrows(() => M.fromJSON({ t: { rowCount: 2, columns: [[1, 2]], rowIds } }, { repair: false }));
    }
  });

  test('repair drops a broken id list: the rows fall back to position', () => {
    const m = M.fromJSON({ t: { rowCount: 2, columns: [[1, 2]], rowIds: ['a', 'a'] } }, { repair: true });
    assertEqual(m.t.rowIds, null);
    assertDeepEqual(m.t.columns, [[1, 2]]);
  });

  test('null rowIds is no ids', () => {
    const m = M.fromJSON({ t: { rowCount: 1, columns: [[1]], rowIds: null } });
    assertEqual(m.t.rowIds, null);
  });
});

suite('table ops keep rowIds in step', () => {
  test('insertRows with given ids, else fresh ones', () => {
    const t = mk();
    insertRows(t, 1, 2, ['n1', 'n2']);
    assertDeepEqual(t.rowIds, ['r0', 'n1', 'n2', 'r1', 'r2', 'r3']);
    insertRows(t, 6, 1);
    assertEqual(t.rowIds.length, 7);
    assertEqual(new Set(t.rowIds).size, 7);
  });

  test('insertRows on a table without ids leaves them null', () => {
    const t = TableData.fromJSON({ rowCount: 1, columns: [[1]] });
    insertRows(t, 0, 2);
    assertEqual(t.rowIds, null);
  });

  test('deleteRows returns the removed ids', () => {
    const t = mk();
    const { removedIds } = deleteRows(t, 1, 2);
    assertDeepEqual(removedIds, ['r1', 'r2']);
    assertDeepEqual(t.rowIds, ['r0', 'r3']);
  });

  test('moveRowData and applyPermutation move the ids with the rows', () => {
    const t = mk();
    moveRowData(t, 0, 2);
    assertDeepEqual(t.rowIds, ['r1', 'r2', 'r0', 'r3']);
    assertDeepEqual(t.columns[0], [2, 3, 1, 4]);
    applyPermutation(t, [3, 2, 1, 0]);
    assertDeepEqual(t.rowIds, ['r3', 'r0', 'r2', 'r1']);
    assertTrue(t.columns[0][0] === 4);
  });
});
