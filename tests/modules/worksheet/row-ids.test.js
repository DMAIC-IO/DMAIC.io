/**
 * Worksheet: stable row ids (`data.rowIds`). Old states load without ids
 * (migration 1.0→1.1 leaves them absent); the first command that changes the
 * row set or order assigns ids to every row in the same undo step; every path
 * that adds rows sets ids; ids move with their rows.
 */
import { suite, test, assert, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { WorksheetModel, newSheetState } from '../../../js/modules/worksheet/domain/model.js';
import { from0 } from '../../../js/modules/worksheet/domain/migrations.js';
import { readWorksheetModel } from '../../../js/modules/worksheet/domain/read.js';
import { setCommandObserver, setHistoryMode, collectInverses } from '../../../js/core/model.js';
import { stateWithRowIds } from '../../../js/core/dataset-ids.js';

const head = (id) => ({ id, name: id, shortName: id, type: 'numeric', unit: null, role: 'continuous', roleManual: false, format: {}, meta: null });

/**
 * A model of version 1.0 (no row ids), or with `rowIds`; history mode `inverse`.
 * @param {{ rowIds?: string[], version?: string }} [opts]
 */
function setup({ rowIds, version = '1.0' } = {}) {
  const data = { rowCount: 4, columns: [[3, 1, 4, 2], ['c', 'a', 'd', 'b']] };
  if (rowIds) data.rowIds = rowIds;
  const json = {
    _schema: { version },
    sheets: [{ id: 's1', name: 'One', columns: [head('a'), { ...head('b'), type: 'text', role: 'categorical' }], formulas: {}, data }],
    sheetCounter: 1,
    activeSheetId: 's1',
    gridView: {},
  };
  const m = WorksheetModel.fromJSON(json);
  setHistoryMode(m, 'inverse');
  const seen = { inverses: null };
  setCommandObserver(m, (_n, _a, _r, inv) => { if (inv) seen.inverses = inv; });
  return { m, seen };
}

const data = (w) => w.m.sheets[0].data;

/** Run a command, undo it, redo it; returns the states before, after and after redo. */
function roundTrip(w, cmd) {
  const before = JSON.stringify(w.m.toJSON());
  w.seen.inverses = null;
  w.m.execute(cmd);
  const after = JSON.stringify(w.m.toJSON());
  const undo = w.seen.inverses;
  assert(Array.isArray(undo) && undo.length > 0, 'inverses collected');
  const redo = collectInverses(w.m, () => { for (const c of [...undo].reverse()) w.m.execute(c); });
  assertEqual(JSON.stringify(w.m.toJSON()), before, 'undo gives the state before');
  collectInverses(w.m, () => { for (const c of [...redo].reverse()) w.m.execute(c); });
  assertEqual(JSON.stringify(w.m.toJSON()), after, 'redo gives the state after');
  return { before: JSON.parse(before), after: JSON.parse(after) };
}

suite('worksheet row ids: format and loading', () => {
  test('a 1.0 state loads without ids and stays without them', () => {
    const w = setup();
    assertEqual(data(w).rowIds, null);
    const out = w.m.toJSON();
    assertEqual(out._schema.version, '1.1');
    assertEqual(Object.hasOwn(out.sheets[0].data, 'rowIds'), false);
  });

  test('a 1.1 state keeps its ids', () => {
    const w = setup({ rowIds: ['r0', 'r1', 'r2', 'r3'], version: '1.1' });
    assertDeepEqual(data(w).rowIds, ['r0', 'r1', 'r2', 'r3']);
  });

  test('from0 carries valid ids of the old form and drops broken ones', () => {
    const old = (rowIds) => ({ sheets: [{ id: 's', name: 'S', state: { rowCount: 2, columns: [{ id: 'c', values: [1, 2] }], rowIds } }] });
    assertDeepEqual(from0(old(['x', 'y'])).sheets[0].data.rowIds, ['x', 'y']);
    assertEqual(Object.hasOwn(from0(old(['x', 'x'])).sheets[0].data, 'rowIds'), false);
    assertEqual(Object.hasOwn(from0(old(undefined)).sheets[0].data, 'rowIds'), false);
  });

  test('a new sheet and a new worksheet have ids on every row', () => {
    const s = newSheetState('S', 's');
    assertEqual(s.data.rowIds.length, s.data.rowCount);
    const m = new WorksheetModel();
    assertEqual(m.sheets[0].data.rowIds.length, m.sheets[0].data.rowCount);
  });

  test('an example state gets ids when loaded (stateWithRowIds)', () => {
    const json = { sheets: [{ id: 's', name: 'S', state: { rowCount: 3, columns: [{ id: 'c', values: [1, 2, 3] }] } }] };
    const out = stateWithRowIds(WorksheetModel, json);
    const ids = out.sheets[0].data.rowIds;
    assertEqual(ids.length, 3);
    assertEqual(new Set(ids).size, 3);
  });

  test('the read surface reports ids only on request', () => {
    const w = setup({ rowIds: ['r0', 'r1', 'r2', 'r3'], version: '1.1' });
    assertTrue(readWorksheetModel(w.m, {}).rowIds.$bulk === true);
    assertDeepEqual(readWorksheetModel(w.m, { fields: ['rowIds'] }).rowIds, ['r0', 'r1', 'r2', 'r3']);
    assertDeepEqual(readWorksheetModel(setup().m, { fields: ['rowIds'] }).rowIds, [null, null, null, null]);
  });
});

suite('worksheet row ids: assignment on the first row write', () => {
  test('a cell edit inside the rows assigns no ids', () => {
    const w = setup();
    w.m.setCells({ sheetId: 's1', columnId: 'a', startRow: 0, values: [9] });
    assertEqual(data(w).rowIds, null);
  });

  for (const [name, cmd] of [
    ['addRows', { type: 'addRows', sheetId: 's1', count: 2, position: 1 }],
    ['removeRows', { type: 'removeRows', sheetId: 's1', startRow: 1, count: 2 }],
    ['moveRow', { type: 'moveRow', sheetId: 's1', fromRow: 0, toRow: 2 }],
    ['sortRows', { type: 'sortRows', sheetId: 's1', columnId: 'a', direction: 'asc' }],
    ['setCells past the end', { type: 'setCells', sheetId: 's1', columnId: 'a', startRow: 3, values: [7, 8] }],
    ['pasteBlock', { type: 'pasteBlock', sheetId: 's1', columnId: 'a', startRow: 0, rows: [['5'], ['6']], header: false }],
    ['fillRange', { type: 'fillRange', sheetId: 's1', source: { c0: 0, r0: 0, c1: 0, r1: 1 }, target: { c0: 0, r0: 0, c1: 0, r1: 3 } }],
    ['writeColumns', { type: 'writeColumns', sheetId: 's1', columns: [{ to: 'a', values: [1, 2] }] }],
    ['importCsv', { type: 'importCsv', sheetId: 's1', csvText: 'x\n1\n2\n3' }],
    ['importColumns', { type: 'importColumns', sheetId: 's1', columns: [{ type: 'numeric', values: [1, 2, 3] }] }],
  ]) {
    test(`${name} assigns ids to every row; undo restores the cells and keeps the ids, redo gives the same state`, () => {
      const w = setup();
      const before = w.m.toJSON();
      assertEqual(Object.hasOwn(before.sheets[0].data, 'rowIds'), false, 'none before');
      w.seen.inverses = null;
      w.m.execute(cmd);
      const after = JSON.stringify(w.m.toJSON());
      const ids = JSON.parse(after).sheets[0].data.rowIds;
      assertEqual(ids.length, JSON.parse(after).sheets[0].data.rowCount);
      assertEqual(new Set(ids).size, ids.length);
      const undo = w.seen.inverses;
      const redo = collectInverses(w.m, () => { for (const c of [...undo].reverse()) w.m.execute(c); });
      const undone = w.m.toJSON();
      const kept = undone.sheets[0].data.rowIds;
      assertEqual(kept.length, before.sheets[0].data.rowCount, 'one id per row after undo');
      assertEqual(new Set(kept).size, kept.length);
      const { rowIds: _ids, ...cells } = undone.sheets[0].data;
      assertDeepEqual({ ...undone, sheets: [{ ...undone.sheets[0], data: cells }] }, before, 'undo gives the cells before');
      collectInverses(w.m, () => { for (const c of [...redo].reverse()) w.m.execute(c); });
      assertEqual(JSON.stringify(w.m.toJSON()), after, 'redo gives the state after');
    });
  }
});

suite('worksheet row ids: ids move with their rows', () => {
  const ids4 = ['r0', 'r1', 'r2', 'r3'];

  test('sortRows reorders the ids with the values, undo restores', () => {
    const w = setup({ rowIds: ids4, version: '1.1' });
    roundTrip(w, { type: 'sortRows', sheetId: 's1', columnId: 'a', direction: 'asc' });
    w.m.sortRows({ sheetId: 's1', columnId: 'a', direction: 'asc' });
    assertDeepEqual(data(w).columns[0], [1, 2, 3, 4]);
    assertDeepEqual(data(w).rowIds, ['r1', 'r3', 'r0', 'r2']);
  });

  test('removeRows and its undo keep the ids of the other rows; undo brings the removed back', () => {
    const w = setup({ rowIds: ids4, version: '1.1' });
    const { after } = roundTrip(w, { type: 'removeRows', sheetId: 's1', startRow: 1, count: 2 });
    assertDeepEqual(after.sheets[0].data.rowIds, ['r0', 'r3']);
  });

  test('addRows gives the new rows fresh ids between the old ones', () => {
    const w = setup({ rowIds: ids4, version: '1.1' });
    w.m.addRows({ sheetId: 's1', count: 1, position: 1 });
    const ids = data(w).rowIds;
    assertEqual(ids.length, 5);
    assertDeepEqual([ids[0], ids[2], ids[3], ids[4]], ids4);
    assertTrue(!ids4.includes(ids[1]));
  });

  test('moveRow moves its id; shrinking with importCsv drops and undo restores the tail ids', () => {
    const w = setup({ rowIds: ids4, version: '1.1' });
    w.m.moveRow({ sheetId: 's1', fromRow: 0, toRow: 3 });
    assertDeepEqual(data(w).rowIds, ['r1', 'r2', 'r3', 'r0']);
    roundTrip(w, { type: 'importCsv', sheetId: 's1', csvText: 'x\n1\n2' });
  });

  test('duplicateSheet copies the ids', () => {
    const w = setup({ rowIds: ids4, version: '1.1' });
    const id = w.m.duplicateSheet({ id: 's1' });
    assertDeepEqual(w.m.sheetById(id).data.rowIds, ids4);
  });
});
