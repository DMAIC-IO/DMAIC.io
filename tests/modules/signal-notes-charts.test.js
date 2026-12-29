/**
 * Signal log and point annotations of the five charts without numbered rules
 * (rare event, short run, time weighted, multivariate, transformed I-MR),
 * against a real worksheet model: which check signalled, annotations that
 * follow their row and their columns, the two model commands with their
 * rejections, and the migration.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { State as RareEvent } from '../../js/modules/rare-event-chart/domain/model.js';
import { State as ShortRun } from '../../js/modules/short-run-chart/domain/model.js';
import { State as TimeWeighted } from '../../js/modules/time-weighted-chart/domain/model.js';
import { State as Multivariate } from '../../js/modules/multivariate-control-chart/domain/model.js';
import { State as Transformed } from '../../js/modules/transformed-imr-chart/domain/model.js';
import { WorksheetModel } from '../../js/modules/worksheet/domain/model.js';
import { readWorksheetModel } from '../../js/modules/worksheet/domain/read.js';
import { evaluateDerived } from '../../js/core/derived.js';
import { setFields } from '../../js/core/model.js';
import { writableByApi } from '../../js/core/api/api-schema.js';
import { annotationEntry } from '../../js/core/point-annotations.js';

const plain = (v) => JSON.parse(JSON.stringify(v));
const ref = (columnId) => ({ instanceId: 'ws1', sheetId: 's1', columnId });
const T = (k) => k;

/** Row 1 has no value: point 1 is row 2. The value of row 20 is far out. */
const BASE = [10, null, 11, 9, 10, 12, 9, 11, 10, 8, 11, 10, 9, 12, 10, 11, 9, 10, 11, 10, 60, 10, 9, 11];
const COLUMNS = {
  x: BASE,
  y: BASE.map((v, i) => (v === null ? null : 20 + ((i * 7) % 5))),
  low: BASE.map((v, i) => (v === null ? null : i === 20 ? 0.5 : v)),
  part: BASE.map((_, i) => (i < 12 ? 'A' : 'B')),
  zeros: BASE.map((v, i) => (i >= 8 && i < 20 ? 0 : v)),
  few: BASE.map((_, i) => (i === 0 ? 1 : null)),
};
const column = (id) => ({ id, name: id, shortName: id, type: id === 'part' ? 'text' : 'numeric', unit: null, role: 'continuous', roleManual: false, format: {}, meta: null });

/** The worksheet, with or without row ids. */
function worksheet({ ids = true } = {}) {
  const data = { rowCount: BASE.length, columns: Object.values(COLUMNS).map((c) => [...c]) };
  if (ids) data.rowIds = BASE.map((_, i) => `row-${i}`);
  return WorksheetModel.fromJSON({
    _schema: { version: ids ? '1.1' : '1.0' },
    sheets: [{ id: 's1', name: 'S', columns: Object.keys(COLUMNS).map(column), formulas: {}, data }],
    sheetCounter: 1, activeSheetId: 's1', gridView: {},
  });
}
const sourceOf = (ws) => ({
  read: (id, options) => { if (id !== 'ws1') throw Object.assign(new Error('unknown_instance'), { code: 'unknown_instance' }); return readWorksheetModel(ws, options); },
  list: () => [{ instanceId: 'ws1', moduleId: 'worksheet' }],
});
const make = (Model, values) => { const m = new Model(); setFields(m, values); return m; };
const log = (m, ws) => evaluateDerived(m, sourceOf(ws), ['signalLog'], T).signalLog;
const at = (m, ws, row) => log(m, ws).find((e) => e.row === row);
const rejected = (fn) => { try { fn(); return null; } catch (e) { return e.param ?? String(e); } };

const CHARTS = [
  { id: 'rare-event-chart', Model: RareEvent, from: '1.0', values: { chartTypeId: 't', columnRef: ref('x') }, other: { columnRef: ref('low') }, none: { columnRef: null }, few: { columnRef: ref('few') }, signal: 'signalLimits' },
  { id: 'short-run-chart', Model: ShortRun, from: '1.0', values: { valuesRef: ref('x'), groupsRef: ref('part') }, other: { valuesRef: ref('low') }, none: { valuesRef: null }, few: { valuesRef: ref('few') }, signal: 'signalZ, signalMr' },
  { id: 'time-weighted-chart', Model: TimeWeighted, from: '1.0', values: { columnRef: ref('x') }, other: { columnRef: ref('low') }, none: { columnRef: null }, few: { columnRef: ref('few') }, signal: 'signalEwma' },
  { id: 'multivariate-control-chart', Model: Multivariate, from: '1.1', values: { columnRefs: [ref('x'), ref('y')] }, other: { columnRefs: [ref('low'), ref('y')] }, none: { columnRefs: [] }, few: { columnRefs: [ref('few'), ref('y')] }, signal: 'signalT2' },
  { id: 'transformed-imr-chart', Model: Transformed, from: '1.0', values: { columnRef: ref('x'), lambdaMode: 'manual', lambdaManual: 0 }, other: { columnRef: ref('low') }, none: { columnRef: null }, few: { columnRef: ref('few') }, signal: 'signalIndividuals, signalMr' },
];

for (const c of CHARTS) {
  suite(`${c.id}: signal log and annotations`, () => {
    test('the outlier is a signal with its check; the row skips the empty cell', () => {
      const e = at(make(c.Model, c.values), worksheet(), 'row-20');
      assertTrue(!!e, 'row-20 signals');
      assertDeepEqual(plain(e), { index: 19, rules: [], comment: '', date: '', user: '', excluded: false, acknowledged: false, signal: c.signal, row: 'row-20' });
    });

    test('without a column or with too few values there is no log', () => {
      const empty = c.id === 'transformed-imr-chart' ? null : [];
      for (const v of [c.none, c.few]) assertDeepEqual(log(make(c.Model, { ...c.values, ...v }), worksheet()), empty);
    });

    test('an annotation follows its row and is kept per choice of columns', () => {
      const ws = worksheet();
      const m = make(c.Model, c.values);
      m.annotate({ index: 19, comment: 'lot on hold', date: '2026-12-23', user: 'Anna' }, sourceOf(ws));
      assertDeepEqual(Object.keys(m.annotationSets[0].annotations), ['row-20']);
      const e = at(m, ws, 'row-20');
      assertDeepEqual([e.comment, e.date, e.user, e.acknowledged], ['lot on hold', '2026-12-23', 'Anna', true]);
      ws.setCells({ sheetId: 's1', columnId: 'x', startRow: 1, values: [10] });
      if (c.id === 'multivariate-control-chart') ws.setCells({ sheetId: 's1', columnId: 'y', startRow: 1, values: [22] });
      assertEqual(at(m, ws, 'row-20').index, 20);
      assertEqual(at(m, ws, 'row-20').comment, 'lot on hold');
      setFields(m, c.other);
      assertTrue(log(m, ws).every((x) => !x.acknowledged), 'another column shows its own set');
      setFields(m, c.values);
      assertEqual(at(m, ws, 'row-20').comment, 'lot on hold');
    });

    test('annotate merges, an empty entry is removed; removeAnnotation removes', () => {
      const src = sourceOf(worksheet());
      const m = make(c.Model, c.values);
      m.annotate({ index: 19, comment: 'x', user: 'Anna' }, src);
      m.annotate({ index: 19, row: 'row-20', date: '2026-01-02' }, src);
      assertDeepEqual(plain(m.annotationSets[0].annotations['row-20']), { comment: 'x', excluded: false, date: '2026-01-02', user: 'Anna' });
      m.annotate({ index: 19, comment: '', date: '', user: '' }, src);
      assertDeepEqual(plain(m.annotationSets), []);
      m.annotate({ index: 19, comment: 'x' }, src);
      m.removeAnnotation({ index: 19, row: 'row-20' }, src);
      assertDeepEqual(plain(m.annotationSets), []);
    });

    test('unknown point, wrong row, missing annotation and missing column are rejected and change nothing', () => {
      const src = sourceOf(worksheet());
      const m = make(c.Model, c.values);
      assertEqual(rejected(() => m.annotate({ index: 23, comment: 'x' }, src)), 'index');
      assertEqual(rejected(() => m.annotate({ index: 19, row: 'row-3', comment: 'x' }, src)), 'row');
      assertEqual(rejected(() => m.removeAnnotation({ index: 19 }, src)), 'index');
      setFields(m, c.none);
      assertEqual(rejected(() => m.annotate({ index: 0, comment: 'x' }, src)), 'index');
      assertDeepEqual(plain(m.annotationSets), []);
    });

    test('without row ids the position is the key', () => {
      const ws = worksheet({ ids: false });
      const m = make(c.Model, c.values);
      m.annotate({ index: 19, comment: 'x' }, sourceOf(ws));
      assertDeepEqual(Object.keys(m.annotationSets[0].annotations), ['19']);
      const e = log(m, ws).find((x) => x.index === 19);
      assertDeepEqual([e.comment, e.row], ['x', null]);
    });

    test('the field: entry shape, not api-writable, empty after the migration, kept on a round trip', () => {
      const f = c.Model.schema.fields.annotationSets;
      assertDeepEqual(Object.keys(f.item.shape.annotations.value.shape), Object.keys(annotationEntry().shape));
      assertEqual(writableByApi(f), false);
      const m = c.Model.fromJSON({ _schema: { version: c.from }, ...plain(c.values) });
      assertDeepEqual(plain(m.annotationSets), []);
      m.annotate({ index: 19, comment: 'x' }, sourceOf(worksheet()));
      assertDeepEqual(plain(c.Model.fromJSON(plain(m.toJSON())).annotationSets), plain(m.annotationSets));
    });
  });
}

suite('signal log: further checks', () => {
  test('rare event, g chart: zeros in a row carry the Benneyan text', () => {
    const texts = log(make(RareEvent, { chartTypeId: 'g', columnRef: ref('zeros') }), worksheet()).map((e) => e.signal);
    assertTrue(texts.includes('signalZeroRun'), texts.join('|'));
    assertTrue(texts.includes('signalLimits'), texts.join('|'));
  });

  test('CUSUM names the side', () => {
    const cusum = (c) => log(make(TimeWeighted, { chartTypeId: 'cusum', columnRef: ref(c), sigmaMethod: 'mr', targetOverride: 10, sigmaOverride: 1 }), worksheet()).map((e) => e.signal);
    assertTrue(cusum('x').includes('signalCusumHigh'));
    assertTrue(cusum('low').includes('signalCusumLow'));
  });
});
