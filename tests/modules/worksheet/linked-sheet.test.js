/**
 * Worksheet: sheets that hold linked columns. Rows stay where they are,
 * because the next update writes by row number.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows } from '../../test-utils.js';
import { WorksheetModel } from '../../../js/modules/worksheet/domain/model.js';
import { linkMeta } from '../../../js/core/table-link/link-meta.js';
import { lockTitle } from '../../../js/core/datagrid/view/lock-text.js';

const ref = (id) => ({ id, source: 'pc1', table: 'stats', params: {}, lang: 'de' });
const col = (id, meta = null) => ({
  id, name: id, shortName: id, type: 'numeric', unit: null, role: 'continuous', roleManual: false, format: {}, meta,
});

function setup() {
  const columns = [
    col('a', linkMeta(ref('l1'), 'a', 'Source', 'ok')),
    col('b', { ...linkMeta(ref('l1'), 'b', 'Source', 'ok'), categoricalCoding: { x: 1 } }),
    col('c', linkMeta(ref('l2'), 'a', 'Source', 'ok')),
    col('u'),
  ];
  return WorksheetModel.fromJSON({
    _schema: { version: '1.0' },
    sheets: [
      { id: 's1', name: 'Linked', columns, formulas: {}, data: { rowCount: 2, columns: [[2, 1], [3, 4], [5, 6], [7, 8]] } },
      { id: 's2', name: 'Free', columns: [col('f')], formulas: {}, data: { rowCount: 2, columns: [[2, 1]] } },
    ],
    sheetCounter: 2,
    activeSheetId: 's1',
    gridView: {},
  });
}

const ROW_COMMANDS = {
  addRows: { count: 1 },
  removeRows: { startRow: 0, count: 1 },
  moveRow: { fromRow: 0, toRow: 1 },
  sortRows: { direction: 'asc' },
  importCsv: { csvText: 'x\n1\n' },
  importColumns: { columns: [{ type: 'numeric', values: [1] }] },
};

suite('worksheet: linked sheets', () => {
  for (const [name, args] of Object.entries(ROW_COMMANDS)) {
    test(`${name} is refused and changes nothing, other sheets are free`, () => {
      const m = setup();
      const before = JSON.stringify(m.toJSON());
      const call = (sheetId, columnId) => m[name]({ sheetId, ...args, ...(name === 'sortRows' ? { columnId } : {}) });
      assertThrows(() => call('s1', 'u'), /sheet "s1" has linked columns/);
      assertEqual(JSON.stringify(m.toJSON()), before);
      call('s2', 'f');
      assertEqual(JSON.stringify(m.toJSON()) === before, false);
    });
  }

  test('writeColumns still grows the sheet', () => {
    const m = setup();
    m.writeColumns({ sheetId: 's1', columns: [{ to: 'a', values: [1, 2, 3] }] });
    assertEqual(m.sheetById('s1').data.rowCount, 3);
  });

  test('a formula column next to the link can be added and edited', () => {
    const m = setup();
    const columnId = m.addColumn({ sheetId: 's1' });
    m.setFormula({ sheetId: 's1', columnId, row: 0, formula: '=1+1' });
    assertEqual(m.sheetById('s1').data.columns[4][0], 2);
  });

  test('a duplicated sheet is an ordinary copy with the same values', () => {
    const m = setup();
    const copy = m.sheetById(m.duplicateSheet({ id: 's1' }));
    assertDeepEqual(copy.columns.map((c) => c.meta?.lock ?? null), [null, null, null, null]);
    assertDeepEqual([...copy.data.columns[0]], [2, 1]);
    assertEqual(m.sheetById('s1').columns[0].meta.lock, 'hard');
  });

  test('removeTableLink frees the columns of that link only and keeps values and coding', () => {
    const m = setup();
    m.removeTableLink({ sheetId: 's1', columnId: 'b' });
    const sheet = m.sheetById('s1');
    assertDeepEqual(sheet.columns.map((c) => c.meta?.lock ?? null), [null, null, 'hard', null]);
    assertDeepEqual(JSON.parse(JSON.stringify(sheet.columns[1].meta)), { categoricalCoding: { x: 1 } });
    assertEqual(sheet.columns[0].meta, null);
    assertDeepEqual([...sheet.data.columns[0]], [2, 1]);
  });

  test('removeTableLink refuses a column without a link', () => {
    assertThrows(() => setup().removeTableLink({ sheetId: 's1', columnId: 'u' }), /column "u" is not linked/);
  });

  test('the lock title of a linked column does not speak of a design', () => {
    const tt = (k) => k;
    assertEqual(lockTitle({ lock: 'hard', reason: 'linked-table-missing' }, tt), 'lockReadOnlyTitle');
    assertEqual(lockTitle({ lock: 'hard', reason: 'run-order' }, tt), 'lockHardTitle');
    assertEqual(lockTitle({ lock: 'soft' }, tt), 'lockSoftTitle');
  });
});
