/**
 * Attribute control chart: annotations follow their worksheet row. A key of
 * digits is a position (old entries, as before); any other key is the id of the
 * worksheet row behind the point (row of the defects column). The tests run
 * against a real worksheet model, so inserting, deleting and sorting is real.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { State } from '../../js/modules/attribute-control-chart/domain/model.js';
import { annotationsOf, rowOfPoint } from '../../js/modules/attribute-control-chart/domain/annotations.js';
import { WorksheetModel } from '../../js/modules/worksheet/domain/model.js';
import { readWorksheetModel } from '../../js/modules/worksheet/domain/read.js';
import { evaluateDerived } from '../../js/core/derived.js';
import { setFields, setHistoryMode, setCommandObserver, collectInverses } from '../../js/core/model.js';

const DEFECTS = [4, 5, 3, 40, 4, 6, 5, 4, 3, 5];
const SIZES = [100, 0, 100, 100, 100, null, 100, 100, 100, 100];
const ref = (columnId, sheetId = 's1') => ({ instanceId: 'ws1', sheetId, columnId });
const T = (k) => k;
const entry = (comment) => ({ comment, excluded: false, date: '', user: '' });

const column = (id) => ({ id, name: id, shortName: id, type: 'numeric', unit: null, role: 'continuous', roleManual: false, format: {}, meta: null });

/**
 * Sheet s1 with defects, sizes and a second defects column; sheet s2 with a
 * shorter size column. With or without row ids.
 */
function worksheet({ ids = true } = {}) {
  const data = { rowCount: DEFECTS.length, columns: [[...DEFECTS], [...SIZES], DEFECTS.map((v) => v + 1)] };
  const short = { rowCount: 6, columns: [[100, 100, 100, 100, 100, 100]] };
  if (ids) {
    data.rowIds = DEFECTS.map((_, i) => `row-${i}`);
    short.rowIds = [0, 1, 2, 3, 4, 5].map((i) => `other-${i}`);
  }
  return WorksheetModel.fromJSON({
    _schema: { version: ids ? '1.1' : '1.0' },
    sheets: [
      { id: 's1', name: 'S', columns: [column('d'), column('n'), column('d2')], formulas: {}, data },
      { id: 's2', name: 'S2', columns: [column('m')], formulas: {}, data: short },
    ],
    sheetCounter: 2, activeSheetId: 's1', gridView: {},
  });
}

/** A Source over the worksheet model. */
const sourceOf = (ws) => ({
  read: (id, options) => { if (id !== 'ws1') throw Object.assign(new Error('unknown_instance'), { code: 'unknown_instance' }); return readWorksheetModel(ws, options); },
  list: () => [{ instanceId: 'ws1', moduleId: 'worksheet' }],
});

const chart = (values = {}) => { const m = new State(); setFields(m, { chartTypeId: 'c', defectsRef: ref('d'), sizeRef: ref('n'), ...values }); return m; };
const derived = (m, ws) => evaluateDerived(m, sourceOf(ws), ['analysis', 'points', 'signalLog'], T);
const shown = (m, ws) => annotationsOf(m, derived(m, ws).analysis?.rows ?? null);
/** The point that shows a note. */
const notedPoint = (m, ws) => { const k = Object.keys(shown(m, ws)); return k.length === 1 ? Number(k[0]) : null; };
/** The rejected parameter of a call, `null` when it passes. */
const rejected = (fn) => { try { fn(); return null; } catch (e) { return e.param ?? String(e); } };

/** A c chart with a note on the point of the value 40 (row-3). */
function noted(ws, values) {
  const m = chart(values);
  m.annotate({ index: derived(m, ws).points.findIndex((p) => p.row === 'row-3'), comment: 'lot on hold' }, sourceOf(ws));
  return m;
}

suite('attribute-control-chart rows behind the points', () => {
  test('c and np: one row per number of the defects column', () => {
    const ws = worksheet();
    ws.setCells({ sheetId: 's1', columnId: 'd', startRow: 1, values: [null] });
    for (const chartTypeId of ['c', 'np']) {
      const { analysis, points } = derived(chart({ chartTypeId }), ws);
      assertDeepEqual(analysis.rows, ['row-0', 'row-2', 'row-3', 'row-4', 'row-5', 'row-6', 'row-7', 'row-8', 'row-9']);
      assertDeepEqual(points.map((p) => p.row), analysis.rows);
    }
  });

  test('p and u: rows without a usable size drop out with their point', () => {
    for (const chartTypeId of ['p', 'u']) {
      const { analysis, points } = derived(chart({ chartTypeId }), worksheet());
      assertDeepEqual(analysis.rows, ['row-0', 'row-2', 'row-3', 'row-4', 'row-6', 'row-7', 'row-8', 'row-9']);
      assertEqual(points.length, analysis.rows.length);
    }
  });

  test('a shorter size column of another sheet: rows are those of the defects column, one per point', () => {
    const { analysis, points } = derived(chart({ chartTypeId: 'p', sizeRef: ref('m', 's2') }), worksheet());
    assertDeepEqual(analysis.rows, [0, 1, 2, 3, 4, 5].map((i) => `row-${i}`));
    assertEqual(points.length, 6);
  });

  test('without row ids: rows and points[].row are null', () => {
    const { analysis, points, signalLog } = derived(chart(), worksheet({ ids: false }));
    assertEqual(analysis.rows, null);
    assertTrue(points.every((p) => p.row === null));
    assertEqual(signalLog[0].row, null);
  });
});

suite('attribute-control-chart annotations follow their row', () => {
  for (const chartTypeId of ['c', 'p']) {
    for (const [name, change] of [
      ['insert a row above', (ws) => {
        ws.addRows({ sheetId: 's1', count: 1, position: 0 });
        ws.setCells({ sheetId: 's1', columnId: 'd', startRow: 0, values: [5] });
        ws.setCells({ sheetId: 's1', columnId: 'n', startRow: 0, values: [100] });
      }],
      ['delete the first row', (ws) => ws.removeRows({ sheetId: 's1', startRow: 0, count: 1 })],
      ['sort descending', (ws) => ws.sortRows({ sheetId: 's1', columnId: 'd', direction: 'desc' })],
    ]) {
      test(`${chartTypeId}: ${name}: the note stays on the value 40, also after a reload`, () => {
        const ws = worksheet();
        const m = noted(ws, { chartTypeId });
        assertDeepEqual(Object.keys(m.annotations), ['row-3']);
        const before = notedPoint(m, ws);
        change(ws);
        const at = notedPoint(m, ws);
        assertTrue(at !== null && at !== before, 'the point moved');
        const { points, signalLog } = derived(m, ws);
        assertEqual(points[at].value, chartTypeId === 'c' ? 40 : 0.4);
        const signal = signalLog.find((e) => e.index === at);
        assertEqual(signal.comment, 'lot on hold');
        assertEqual(signal.row, 'row-3');
        assertEqual(signalLog.filter((e) => e.acknowledged).length, 1);
        assertEqual(notedPoint(State.fromJSON(m.toJSON()), WorksheetModel.fromJSON(ws.toJSON())), at);
      });
    }
  }

  test('switching from p to c: the note stays on its row although the index differs', () => {
    const ws = worksheet();
    const m = noted(ws, { chartTypeId: 'p' });
    assertEqual(notedPoint(m, ws), 2);
    m.chartTypeId = 'c';
    assertEqual(notedPoint(m, ws), 3);
  });

  test('a deleted row hides the note but keeps it stored; undo of the delete shows it again', () => {
    const ws = worksheet();
    const m = noted(ws);
    setHistoryMode(ws, 'inverse');
    let undo = null;
    setCommandObserver(ws, (_n, _a, _r, inv) => { if (inv) undo = inv; });
    ws.removeRows({ sheetId: 's1', startRow: 3, count: 1 });
    const inverses = undo;
    assertDeepEqual(shown(m, ws), {});
    assertDeepEqual(Object.keys(m.annotations), ['row-3']);
    collectInverses(ws, () => { for (const c of [...inverses].reverse()) ws.execute(c); });
    assertEqual(notedPoint(m, ws), 3);
  });

  test('the notes of a second column pair are stored under rows as well', () => {
    const ws = worksheet();
    const m = noted(ws);
    m.defectsRef = ref('d2');
    m.annotate({ index: 1, comment: 'second' }, sourceOf(ws));
    assertDeepEqual(Object.keys(m.pairAnnotations[0].annotations), ['row-1']);
    ws.removeRows({ sheetId: 's1', startRow: 0, count: 1 });
    assertEqual(notedPoint(m, ws), 0);
    m.defectsRef = ref('d');
    assertEqual(notedPoint(m, ws), 2);
  });
});

suite('attribute-control-chart annotation commands with rows', () => {
  test('a named row must be the row of the point; nothing is stored otherwise', () => {
    const ws = worksheet();
    const m = chart();
    const src = sourceOf(ws);
    for (const row of ['row-4', 'gone', '3', '']) assertEqual(rejected(() => m.annotate({ index: 3, row, comment: 'x' }, src)), 'row', row);
    assertDeepEqual(Object.keys(m.annotations), []);
    m.annotate({ index: 3, row: 'row-3', comment: 'x' }, src);
    assertDeepEqual(Object.keys(m.annotations), ['row-3']);
    assertEqual(rejected(() => m.removeAnnotation({ index: 3, row: 'row-4' }, src)), 'row');
    m.removeAnnotation({ index: 3, row: 'row-3' }, src);
    assertDeepEqual(Object.keys(m.annotations), []);
  });

  test('removal by index alone finds the row entry; a point without a note is rejected', () => {
    const ws = worksheet();
    const m = noted(ws);
    assertEqual(rejected(() => m.removeAnnotation({ index: 1 }, sourceOf(ws))), 'index');
    m.removeAnnotation({ index: 3 }, sourceOf(ws));
    assertDeepEqual(Object.keys(m.annotations), []);
  });

  test('without row ids the write is positional; without a reader it is rejected beside row entries', () => {
    const old = chart();
    old.annotate({ index: 3, comment: 'old' }, sourceOf(worksheet({ ids: false })));
    assertDeepEqual(Object.keys(old.annotations), ['3']);
    const m = noted(worksheet());
    assertEqual(rejected(() => m.annotate({ index: 1, comment: 'y' })), 'row');
  });

  test('old position entries stay until their next write, then follow the row', () => {
    const ws = worksheet();
    const m = chart({ annotations: { 3: entry('old'), 5: entry('other') } });
    assertEqual(shown(m, ws)[3].comment, 'old');
    assertEqual(rowOfPoint(m, derived(m, ws).analysis.rows, 3), 'row-3');
    m.annotate({ index: 3, user: 'Anna' }, sourceOf(ws));
    assertDeepEqual(Object.keys(m.annotations).sort(), ['5', 'row-3']);
    assertEqual(m.annotations['row-3'].comment, 'old', 'merged, not replaced');
    ws.removeRows({ sheetId: 's1', startRow: 0, count: 1 });
    assertEqual(shown(m, ws)[2].comment, 'old');
    assertEqual(shown(m, ws)[5].comment, 'other');
  });

  test('schema 1.2; a 1.1 state loads unchanged', () => {
    const json = { _schema: { version: '1.1' }, chartTypeId: 'c', defectsRef: ref('d'), annotations: { 3: entry('a') }, annotationPair: { defectsRef: ref('d'), sizeRef: null }, pairAnnotations: [{ defectsRef: ref('d2'), sizeRef: null, annotations: { 1: entry('b') } }] };
    const out = State.fromJSON(json).toJSON();
    assertEqual(out._schema.version, '1.3');
    assertDeepEqual(out.annotations, json.annotations);
    assertDeepEqual(out.pairAnnotations, json.pairAnnotations);
  });
});
