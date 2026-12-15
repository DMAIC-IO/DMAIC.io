/**
 * Control chart: annotations follow their worksheet row. A key of digits is a
 * position (old entries, as before); any other key is the id of the row the
 * annotation belongs to (worksheet `data.rowIds`). The tests run against a real
 * worksheet model, so inserting, deleting and sorting rows is the real thing.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/control-chart/domain/model.js';
import { annotationsOf, resolveAnnotations, rowOfPoint, withAnnotation } from '../../../js/modules/control-chart/domain/annotations.js';
import { inputsOf, analyze } from '../../../js/modules/control-chart/domain/analyze.js';
import { WorksheetModel } from '../../../js/modules/worksheet/domain/model.js';
import { readWorksheetModel } from '../../../js/modules/worksheet/domain/read.js';
import { sourceColumns } from '../../../js/core/source-columns.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { setFields, setHistoryMode, setCommandObserver, collectInverses } from '../../../js/core/model.js';

const VALUES = [10, 11, 9, 30, 10, 12, 8, 11, 10, 9];
const REF = { instanceId: 'ws1', sheetId: 's1', columnId: 'c' };
const T = (k) => k;

/**
 * A worksheet with one numeric column, with or without row ids.
 * @param {{ ids?: boolean, values?: any[] }} [opts]
 */
function worksheet({ ids = true, values = VALUES } = {}) {
  const data = { rowCount: values.length, columns: [values] };
  if (ids) data.rowIds = values.map((_, i) => `row-${i}`);
  return WorksheetModel.fromJSON({
    _schema: { version: ids ? '1.1' : '1.0' },
    sheets: [{ id: 's1', name: 'S', columns: [{ id: 'c', name: 'c', shortName: 'C1', type: 'numeric', unit: null, role: 'continuous', roleManual: false, format: {}, meta: null }], formulas: {}, data }],
    sheetCounter: 1, activeSheetId: 's1', gridView: {},
  });
}

/** @param {any} ws @returns {any} a Source over the worksheet model */
const sourceOf = (ws) => ({
  read: (id, options) => { if (id !== 'ws1') throw Object.assign(new Error('unknown_instance'), { code: 'unknown_instance' }); return readWorksheetModel(ws, options); },
  list: () => [{ instanceId: 'ws1', moduleId: 'worksheet' }],
});

/** @param {Record<string, any>} [values] */
const chart = (values = {}) => { const m = new State(); setFields(m, { columnRef: REF, ...values }); return m; };

/** The analysis' value rows and the resolved annotations for a chart and a worksheet. */
function resolved(m, ws) {
  const a = analyze(inputsOf(m, sourceColumns(sourceOf(ws))));
  return { a, ann: annotationsOf(m, a?.rows ?? null) };
}

/** The value of the point an annotation sits on (I-MR). */
const valueAt = (ws, a, index) => a.fit.subcharts.i.values[index];

suite('control-chart annotations: resolution', () => {
  test('position keys apply by position, row keys at their row, a row key wins a point', () => {
    const stored = { 0: { comment: 'pos0' }, 2: { comment: 'pos2' }, b: { comment: 'row-b' } };
    const { byPoint, keyAt } = resolveAnnotations(stored, ['a', 'c', 'b'], 1);
    assertDeepEqual(Object.keys(byPoint), ['0', '2']);
    assertEqual(byPoint[2].comment, 'row-b');
    assertEqual(keyAt[2], 'b');
    assertEqual(byPoint[0].comment, 'pos0');
  });

  test('a row that is gone shows nothing; without rows only positions apply', () => {
    const stored = { 1: { comment: 'pos1' }, gone: { comment: 'x' } };
    assertDeepEqual(Object.keys(resolveAnnotations(stored, ['a', 'b'], 1).byPoint), ['1']);
    assertDeepEqual(Object.keys(resolveAnnotations(stored, null, 1).byPoint), ['1']);
  });

  test('subgroups: a row key applies to the subgroup containing the row; the earliest row wins', () => {
    const rows = ['a', 'b', 'c', 'd', 'e', 'f'];
    const { byPoint } = resolveAnnotations({ d: { comment: 'd' }, c: { comment: 'c' }, f: { comment: 'f' } }, rows, 2);
    assertEqual(byPoint[1].comment, 'c');
    assertEqual(byPoint[2].comment, 'f');
  });

  test('rowOfPoint: the key of the annotation shown, else the first row of the point', () => {
    const m = chart({ chartTypeId: 'xbar-r', subgroupSize: 2, subgroupAnnotations: { 2: { d: { comment: 'd', excluded: false, date: '', user: '' } } } });
    const rows = ['a', 'b', 'c', 'd'];
    assertEqual(rowOfPoint(m, rows, 1), 'd');
    assertEqual(rowOfPoint(m, rows, 0), 'a');
    assertEqual(rowOfPoint(m, null, 0), null);
  });
});

suite('control-chart annotations follow their row', () => {
  /** Annotate and exclude point 3 (value 30) through the model command with its row. */
  function annotated(ws) {
    const m = chart();
    const { a } = resolved(m, ws);
    m.annotate({ index: 3, row: rowOfPoint(m, a.rows, 3), comment: 'Ausreißer', excluded: true });
    return m;
  }

  test('the annotation is stored under the row id', () => {
    const ws = worksheet();
    const m = annotated(ws);
    assertDeepEqual(Object.keys(m.annotations), ['row-3']);
  });

  for (const [name, change] of [
    ['insert a row with a value above', (ws) => {
      ws.addRows({ sheetId: 's1', count: 1, position: 1 });
      ws.setCells({ sheetId: 's1', columnId: 'c', startRow: 1, values: [5] });
    }],
    ['delete a row above', (ws) => ws.removeRows({ sheetId: 's1', startRow: 0, count: 2 })],
    ['sort the column', (ws) => ws.sortRows({ sheetId: 's1', columnId: 'c', direction: 'asc' })],
  ]) {
    test(`${name}: annotation and exclusion stay on the value 30`, () => {
      const ws = worksheet();
      const m = annotated(ws);
      change(ws);
      const { a, ann } = resolved(m, ws);
      const [index] = Object.keys(ann).map(Number);
      assertTrue(index !== 3, 'the point moved');
      assertEqual(valueAt(ws, a, index), 30);
      assertTrue(ann[index].excluded);
      // Reload of both: the same.
      const ws2 = WorksheetModel.fromJSON(ws.toJSON());
      const m2 = State.fromJSON(m.toJSON());
      const again = resolved(m2, ws2);
      assertEqual(valueAt(ws2, again.a, Number(Object.keys(again.ann)[0])), 30);
    });
  }

  test('a non-numeric row above does not shift the annotation', () => {
    const ws = worksheet();
    const m = annotated(ws);
    ws.addRows({ sheetId: 's1', count: 1, position: 0 });
    ws.setCells({ sheetId: 's1', columnId: 'c', startRow: 0, values: [null] });
    const { a, ann } = resolved(m, ws);
    assertEqual(valueAt(ws, a, Number(Object.keys(ann)[0])), 30);
  });

  test('deleting the annotated row hides the annotation; it stays stored', () => {
    const ws = worksheet();
    const m = annotated(ws);
    ws.removeRows({ sheetId: 's1', startRow: 3, count: 1 });
    assertDeepEqual(resolved(m, ws).ann, {});
    assertDeepEqual(Object.keys(m.annotations), ['row-3']);
  });

  test('signalLog and points report the row of each point', () => {
    const ws = worksheet();
    const m = annotated(ws);
    const d = evaluateDerived(m, sourceOf(ws), ['signalLog', 'points'], T);
    assertEqual(d.points[3].row, 'row-3');
    assertEqual(d.points[0].row, 'row-0');
  });
});

suite('control-chart annotations survive undo of the write that gave the rows ids', () => {
  test('old sheet: sort assigns ids, annotate and exclude, undo sort, redo — the annotation stays on its value', () => {
    const ws = worksheet({ ids: false });
    setHistoryMode(ws, 'inverse');
    const seen = { inverses: null };
    setCommandObserver(ws, (_n, _a, _r, inv) => { if (inv) seen.inverses = inv; });
    ws.sortRows({ sheetId: 's1', columnId: 'c', direction: 'asc' });
    const undo = seen.inverses;
    const m = chart();
    let { a } = resolved(m, ws);
    const at = a.fit.subcharts.i.values.indexOf(30);
    m.annotate({ index: at, comment: 'Ausreißer', excluded: true }, sourceOf(ws));
    const [key] = Object.keys(m.annotations);
    assertTrue(!/^\d+$/.test(key), 'stored under a row id');

    const redo = collectInverses(ws, () => { for (const c of [...undo].reverse()) ws.execute(c); });
    let ann;
    ({ a, ann } = resolved(m, ws));
    assertDeepEqual(a.fit.subcharts.i.values, VALUES, 'undo restored the order');
    assertTrue(a.rows !== null, 'the ids are kept');
    assertEqual(ann[3]?.comment, 'Ausreißer', 'the annotation is back on the value 30');
    assertEqual(ann[3]?.excluded, true);

    collectInverses(ws, () => { for (const c of [...redo].reverse()) ws.execute(c); });
    ({ a, ann } = resolved(m, ws));
    assertEqual(ann[at]?.comment, 'Ausreißer', 'redo: still on the value 30');
    assertEqual(valueAt(ws, a, at), 30);
  });
});

suite('control-chart annotations: old data keeps working by position', () => {
  test('without row ids a write is positional, as before', () => {
    const ws = worksheet({ ids: false });
    const m = chart();
    const { a } = resolved(m, ws);
    assertEqual(a.rows, null);
    m.annotate({ index: 3, comment: 'alt' });
    assertDeepEqual(Object.keys(m.annotations), ['3']);
  });

  test('an old positional entry stays positional until its next write, then follows its row', () => {
    const ws = worksheet();
    const m = chart({ annotations: { 3: { comment: 'alt', excluded: true, date: '', user: '' }, 5: { comment: 'other', excluded: false, date: '', user: '' } } });
    let { a, ann } = resolved(m, ws);
    assertEqual(ann[3].comment, 'alt');
    m.annotate({ index: 3, row: rowOfPoint(m, a.rows, 3), comment: 'neu' });
    assertDeepEqual(Object.keys(m.annotations).sort(), ['5', 'row-3']);
    ws.addRows({ sheetId: 's1', count: 1, position: 0 });
    ws.setCells({ sheetId: 's1', columnId: 'c', startRow: 0, values: [5] });
    ({ a, ann } = resolved(m, ws));
    assertEqual(ann[4].comment, 'neu', 'written entry follows its row');
    assertEqual(ann[5].comment, 'other', 'untouched entry keeps its position');
  });

  test('annotate by index alone: the row is resolved at call time through the reader (reads: true)', () => {
    const ws = worksheet();
    const m = chart();
    m.annotate({ index: 3, comment: 'Ausreißer', excluded: true }, sourceOf(ws));
    assertDeepEqual(Object.keys(m.annotations), ['row-3']);
    ws.addRows({ sheetId: 's1', count: 1, position: 0 });
    ws.setCells({ sheetId: 's1', columnId: 'c', startRow: 0, values: [5] });
    // Again by index alone, at the point's new place: the same entry, not a second one.
    m.annotate({ index: 4, comment: 'neu' }, sourceOf(ws));
    assertDeepEqual(Object.keys(m.annotations), ['row-3']);
    assertEqual(m.annotations['row-3'].comment, 'neu');
    assertEqual(m.annotations['row-3'].excluded, true);
    m.removeAnnotation({ index: 4 }, sourceOf(ws));
    assertDeepEqual(Object.keys(m.annotations), []);
  });

  test('index alone on an old positional entry re-keys it to its row; removal by index finds it', () => {
    const ws = worksheet();
    const m = chart({ annotations: { 3: { comment: 'alt', excluded: true, date: '', user: '' }, 5: { comment: 'other', excluded: false, date: '', user: '' } } });
    m.annotate({ index: 3, comment: 'neu' }, sourceOf(ws));
    assertDeepEqual(Object.keys(m.annotations).sort(), ['5', 'row-3']);
    assertEqual(m.annotations['row-3'].excluded, true, 'the old entry was merged, not duplicated');
    m.removeAnnotation({ index: 5 }, sourceOf(ws));
    assertDeepEqual(Object.keys(m.annotations), ['row-3']);
  });

  test('index alone without row ids stays positional, also with a reader', () => {
    const ws = worksheet({ ids: false });
    const m = chart();
    m.annotate({ index: 3, comment: 'alt' }, sourceOf(ws));
    assertDeepEqual(Object.keys(m.annotations), ['3']);
  });

  test('with the reader a named row must be a plotted row of that point', () => {
    const ws = worksheet();
    const m = chart();
    const src = sourceOf(ws);
    for (const [row, why] of [['row-x', 'not a plotted row'], ['row-4', 'row of another point']]) {
      let err = null;
      try { m.annotate({ index: 3, row, comment: 'y' }, src); } catch (e) { err = e; }
      assertTrue(err && err.param === 'row', `${why}: rejected with param row`);
    }
    let err = null;
    try { m.removeAnnotation({ index: 3, row: 'row-4' }, src); } catch (e) { err = e; }
    assertTrue(err && err.param === 'row', 'removeAnnotation checks the row as well');
    m.annotate({ index: 3, row: 'row-3', comment: 'ok' }, src);
    assertDeepEqual(Object.keys(m.annotations), ['row-3']);
  });

  test('X̄ with the reader: only the row points[index].row reports is accepted, not another row of the subgroup', () => {
    const ws = worksheet();
    const m = chart({ chartTypeId: 'xbar-r', subgroupSize: 2 });
    const src = sourceOf(ws);
    // Subgroup 1 holds rows row-2 and row-3; points[1].row is its first row.
    let err = null;
    try { m.annotate({ index: 1, row: 'row-3', comment: 'hidden' }, src); } catch (e) { err = e; }
    assertTrue(err && err.param === 'row', 'a non-first row of the subgroup is rejected');
    assertDeepEqual(m.subgroupAnnotations, {}, 'nothing stored');
    m.annotate({ index: 1, row: 'row-2', comment: 'shown' }, src);
    assertDeepEqual(Object.keys(m.subgroupAnnotations[2]), ['row-2']);
    assertEqual(annotationsOf(m, resolved(m, ws).a.rows)[1].comment, 'shown');
  });

  test('annotate without row and without a reader is rejected once the set holds row entries', () => {
    const m = chart({ annotations: { 'row-1': { comment: 'x', excluded: false, date: '', user: '' } } });
    let err = null;
    try { m.annotate({ index: 2, comment: 'y' }); } catch (e) { err = e; }
    assertTrue(err && err.param === 'row', 'rejected with param row');
  });

  test('a row of digits is rejected (it would read as a position)', () => {
    const m = chart();
    let err = null;
    try { m.annotate({ index: 2, row: '7', comment: 'y' }); } catch (e) { err = e; }
    assertTrue(err && err.param === 'row');
  });

  test('removeAnnotation by row, and by position as before', () => {
    const m = chart({ annotations: { 'row-1': { comment: 'x', excluded: false, date: '', user: '' }, 4: { comment: 'p', excluded: false, date: '', user: '' } } });
    m.removeAnnotation({ index: 1, row: 'row-1' });
    assertDeepEqual(Object.keys(m.annotations), ['4']);
    m.removeAnnotation({ index: 4, row: 'row-4' });
    assertDeepEqual(Object.keys(m.annotations), []);
  });

  test('withAnnotation replaces the positional entry it shows by a row entry', () => {
    const m = chart({ annotations: { 2: { comment: 'p', excluded: false, date: '', user: '' } } });
    const next = withAnnotation(m, 2, { comment: 'q', excluded: false, date: '', user: '' }, 'row-2');
    assertDeepEqual(Object.keys(next.annotations), ['row-2']);
  });

  test('schema 1.4; a 1.3 state loads unchanged', () => {
    const json = { _schema: { version: '1.3' }, chartTypeId: 'i-mr', columnRef: REF, annotations: { 3: { comment: 'a', excluded: true, date: '', user: '' } } };
    const m = State.fromJSON(json, { repair: true });
    const out = m.toJSON();
    assertEqual(out._schema.version, '1.4');
    assertDeepEqual(out.annotations, json.annotations);
  });
});
