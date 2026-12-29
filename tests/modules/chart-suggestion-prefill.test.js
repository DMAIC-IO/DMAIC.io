/**
 * Unit tests for chart-suggestion domain/prefill.js (Diagrammtyp → Zielmodul-Vorbelegung).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { setFields } from '../../js/core/model.js';
import { CALLER_PHASE_MODULES } from '../../js/core/router/instance-ops.js';
import { buildPrefill, CHART_TYPE_TO_PREFILL, MODULE_PREFILL } from '../../js/modules/chart-suggestion/domain/prefill.js';
import { State as XyState } from '../../js/modules/xy-plot/domain/model.js';
import { State as HistogramState } from '../../js/modules/histogram/domain/model.js';
import { State as IvpState } from '../../js/modules/individual-value-plot/domain/model.js';
import { State as DotPlotState } from '../../js/modules/dot-plot/domain/model.js';
import { State as MosaicState } from '../../js/modules/mosaic/domain/model.js';
import { State as ParetoState } from '../../js/modules/pareto/domain/model.js';
import { State as BarState } from '../../js/modules/bar/domain/model.js';
import { State as HeatmapState } from '../../js/modules/heatmap/domain/model.js';
import { State as BoxplotState } from '../../js/modules/boxplot/domain/model.js';
import { State as ProbabilityPlotState } from '../../js/modules/probability-plot/domain/model.js';
import { State as RunChartState } from '../../js/modules/run-chart/domain/model.js';
import { State as TransformedImrState } from '../../js/modules/transformed-imr-chart/domain/model.js';
import { State as ControlChartState } from '../../js/modules/control-chart/domain/model.js';

const DEFAULTS = { context: { cycle: 'dmaic', confidenceLevel: 95 } };

/** A new instance of the target with the prefilled values, as the stack fills it. */
function filled(State, prefill, opts = DEFAULTS) {
  const m = State.fromJSON({}, opts);
  setFields(m, prefill.values);
  return m;
}

/** The rows without their ids; every row must have one of its own. */
function rowsOf(m) {
  const rows = JSON.parse(JSON.stringify(m.datasets));
  assertTrue(rows.every((r) => typeof r.id === 'string' && r.id !== ''), `every row carries an id: ${JSON.stringify(rows)}`);
  assertEqual(new Set(rows.map((r) => r.id)).size, rows.length, 'ids are unique');
  return rows.map(({ id: _id, ...row }) => row);
}

function col(id, role, values, name) {
  return { id, name: name || id, role, type: role === 'date' ? 'date' : (role === 'continuous' ? 'numeric' : 'text'), values, roleConfirmed: false };
}
const cont = (n, id) => col(id || 'c', 'continuous', Array.from({ length: n }, (_, i) => i + 1));
const cat = (vals, id) => col(id || 'g', 'categorical', vals);

suite('chart-suggestion domain — buildPrefill', () => {
  test('MODULE_PREFILL ist exportiert', () => {
    assertEqual(typeof MODULE_PREFILL.histogram, 'function');
  });

  test('null ohne Quellkennungen', () => {
    assertEqual(buildPrefill('scatter', [cont(10, 'a'), cont(10, 'b')], '', ''), null);
    assertEqual(buildPrefill('scatter', [cont(10, 'a'), cont(10, 'b')], 'ws', ''), null);
  });

  test('null für Typen ohne Zielmodul (pie, unbekannt, null)', () => {
    assertEqual(buildPrefill('pie', [cat(['a', 'b'], 'g')], 'ws', 's'), null);
    assertEqual(buildPrefill('nope', [cont(3)], 'ws', 's'), null);
    assertEqual(buildPrefill(null, [cont(3)], 'ws', 's'), null);
  });

  test('dot-plot: one row per value column with the group, fills the new instance', () => {
    const p = buildPrefill('dot-plot', [cont(10, 'a'), cat(['x', 'y'], 'g')], 'ws', 's');
    assertEqual(p.target, 'dot-plot');
    const m = filled(DotPlotState, p);
    assertDeepEqual(rowsOf(m), [{
      value: { instanceId: 'ws', sheetId: 's', columnId: 'a' },
      group: { instanceId: 'ws', sheetId: 's', columnId: 'g' },
      group2: null, group3: null,
    }]);
    assertEqual(typeof p.values.datasets[0].id, 'string');
    assertEqual(buildPrefill('dot-plot', [cont(5, 'a'), cont(5, 'b')], 'ws', 's').values.datasets.length, 2);
    assertEqual(buildPrefill('dot-plot', [cat(['x'], 'g')], 'ws', 's'), null);
  });

  test('scatter → xy-plot mit zwei Bezügen', () => {
    const p = buildPrefill('scatter', [cont(10, 'a'), cont(10, 'b')], 'ws', 's');
    assertEqual(p.target, 'xy-plot');
    assertDeepEqual(p.values.datasets[0].x, { instanceId: 'ws', sheetId: 's', columnId: 'a' });
    assertEqual(p.values.datasets[0].y.columnId, 'b');
    assertEqual(p.values.datasets[0].group, null);
  });

  test('scatter → xy-plot: die Vorbelegung ergibt Zeile x/y', () => {
    const p = buildPrefill('scatter', [cont(10, 'a'), cont(10, 'b')], 'ws', 's');
    const m = filled(XyState, p);
    assertDeepEqual(rowsOf(m), [{
      x: { instanceId: 'ws', sheetId: 's', columnId: 'a' },
      y: { instanceId: 'ws', sheetId: 's', columnId: 'b' },
      group: null,
      size: null,
      errorBars: { mode: 'none' },
    }]);
  });

  test('scatter → xy-plot: the prefilled row carries an id, and the new instance keeps it', () => {
    const p = buildPrefill('scatter', [cont(10, 'a'), cont(10, 'b')], 'ws', 's');
    const { id } = p.values.datasets[0];
    assertTrue(typeof id === 'string' && id !== '', `id expected, got ${id}`);
    assertEqual(filled(XyState, p).datasets[0].id, id);
  });

  test('histogram → every prefilled row carries its own id, and the new instance keeps it', () => {
    const p = buildPrefill('histogram', [cont(20, 'a'), cont(20, 'b')], 'ws', 's');
    const ids = p.values.datasets.map((d) => d.id);
    assertTrue(ids.every((id) => typeof id === 'string' && id !== '') && ids[0] !== ids[1], JSON.stringify(ids));
    assertDeepEqual(filled(HistogramState, p).datasets.map((d) => d.id), ids);
  });

  test('scatter mit einer stetigen Spalte → null', () => {
    assertEqual(buildPrefill('scatter', [cont(10, 'a')], 'ws', 's'), null);
  });

  test('histogram → datasets mit valueRef', () => {
    const p = buildPrefill('histogram', [cont(20, 'a')], 'ws', 's');
    assertEqual(p.target, 'histogram');
    assertEqual(p.values.datasets[0].valueRef.columnId, 'a');
  });

  test('bar mit 1 stetig + 1 kategorial: die Vorbelegung ergibt Zeile x/y', () => {
    const r = (c) => ({ instanceId: 'ws', sheetId: 's', columnId: c });
    const p = buildPrefill('bar', [cont(10, 'y'), cat(['A', 'B'], 'g')], 'ws', 's');
    assertEqual(p.target, 'bar');
    const m = filled(BarState, p);
    assertDeepEqual(rowsOf(m), [{ x: r('g'), y: r('y'), g: null }]);
    assertEqual(m.aggregation, 'mean');
    assertEqual(m.stacked, false);
  });

  test('bar mit 2 kategorial → gestapelt in der neuen Instanz', () => {
    const r = (c) => ({ instanceId: 'ws', sheetId: 's', columnId: c });
    const p = buildPrefill('bar', [cat(['X'], 'a'), cat(['P'], 'b')], 'ws', 's');
    const m = filled(BarState, p);
    assertDeepEqual(rowsOf(m), [{ x: r('a'), y: null, g: r('b') }]);
    assertEqual(m.stacked, true);
  });

  test('mosaic braucht 2 kategoriale; die Vorbelegung ergibt Zeile x/g', () => {
    assertEqual(buildPrefill('mosaic', [cat(['X'], 'a')], 'ws', 's'), null);
    const p = buildPrefill('mosaic', [cat(['X'], 'a'), cat(['P'], 'b')], 'ws', 's');
    assertEqual(p.target, 'mosaic');
    const m = filled(MosaicState, p);
    const r = (c) => ({ instanceId: 'ws', sheetId: 's', columnId: c });
    assertDeepEqual(rowsOf(m), [{ x: r('a'), g: r('b') }]);
    assertDeepEqual(JSON.parse(JSON.stringify(m.chart)), {});
  });

  test('heatmap mit 1 stetig + 2 kategorial → Mittelwert; die Vorbelegung ergibt Zeile x/g/v', () => {
    const r = (c) => ({ instanceId: 'ws', sheetId: 's', columnId: c });
    const p = buildPrefill('heatmap', [cont(10, 'y'), cat(['A'], 'a'), cat(['P'], 'b')], 'ws', 's');
    assertEqual(p.target, 'heatmap');
    const m = filled(HeatmapState, p);
    assertDeepEqual(rowsOf(m), [{ x: r('b'), g: r('a'), v: r('y') }]);
    assertEqual(m.aggregation, 'mean');
  });

  test('run-chart: die Vorbelegung ergibt columnRef mit Vorgabe-α', () => {
    const p = buildPrefill('run-chart', [cont(10, 'a')], 'ws', 's');
    assertEqual(p.target, 'run-chart');
    const m = filled(RunChartState, p);
    assertDeepEqual(JSON.parse(JSON.stringify(m.columnRef)), { instanceId: 'ws', sheetId: 's', columnId: 'a' });
    assertEqual(m.alpha, 0.05);
  });

  test('die probability-plot-Vorbelegung ergibt Zeile valueRef/groupRef', () => {
    const p = buildPrefill('probability-plot', [cont(10, 'a')], 'ws', 's');
    assertEqual(p.target, 'probability-plot');
    const m = filled(ProbabilityPlotState, p);
    assertDeepEqual(rowsOf(m), [
      { valueRef: { instanceId: 'ws', sheetId: 's', columnId: 'a' }, groupRef: null },
    ]);
  });

  test('transformed-imr-chart: die Vorbelegung ergibt columnRef mit Modus auto', () => {
    const p = buildPrefill('transformed-imr-chart', [cont(30, 'a')], 'ws', 's');
    assertEqual(p.target, 'transformed-imr-chart');
    const m = filled(TransformedImrState, p);
    assertDeepEqual(JSON.parse(JSON.stringify(m.columnRef)), { instanceId: 'ws', sheetId: 's', columnId: 'a' });
    assertEqual(m.lambdaMode, 'auto');
    assertEqual(m.lambdaManual, 0);
  });

  test('control-chart: die Vorbelegung ergibt Bezug mit I-MR; mit Datumsspalte → null', () => {
    const p = buildPrefill('control-chart', [cont(30, 'a')], 'ws', 's');
    assertEqual(p.target, 'control-chart');
    const m = filled(ControlChartState, p);
    assertDeepEqual(JSON.parse(JSON.stringify(m.columnRef)), { instanceId: 'ws', sheetId: 's', columnId: 'a' });
    assertEqual(m.chartTypeId, 'i-mr');
    assertEqual(m.subgroupSize, 1);
    const d = col('d', 'date', ['2026-01-02', '2026-01-01']);
    assertEqual(buildPrefill('control-chart', [d, cont(2, 'a')], 'ws', 's'), null);
  });

  test('boxplot/ivp: ein Gruppenbezug je Reihe; die boxplot-Vorbelegung ergibt Zeilen value/group', () => {
    const r = (c) => ({ instanceId: 'ws', sheetId: 's', columnId: c });
    const p = buildPrefill('boxplot', [cont(5, 'a'), cont(5, 'b'), cat(['x'], 'g')], 'ws', 's');
    assertEqual(p.target, 'boxplot');
    const m = filled(BoxplotState, p);
    assertDeepEqual(rowsOf(m), [
      { value: r('a'), group: r('g') },
      { value: r('b'), group: r('g') },
    ]);
    const q = buildPrefill('individual-value-plot', [cont(5, 'a')], 'ws', 's');
    assertEqual(q.target, 'individual-value-plot');
    assertEqual(q.values.datasets[0].group, null);
  });

  test('individual-value-plot: die Vorbelegung ergibt Zeilen value/group', () => {
    const p = buildPrefill('individual-value-plot', [cont(5, 'a'), cont(5, 'b'), cat(['x'], 'g')], 'ws', 's');
    const m = filled(IvpState, p);
    const r = (c) => ({ instanceId: 'ws', sheetId: 's', columnId: c });
    assertDeepEqual(rowsOf(m), [
      { value: r('a'), group: r('g'), group2: null, group3: null },
      { value: r('b'), group: r('g'), group2: null, group3: null },
    ]);
    const q = buildPrefill('individual-value-plot', [cont(5, 'a')], 'ws', 's');
    assertDeepEqual(rowsOf(filled(IvpState, q)), [
      { value: r('a'), group: null, group2: null, group3: null },
    ]);
  });

  test('individual-value-plot: die Vorbelegung folgt dem Konfidenzniveau der Einstellung', () => {
    const p = buildPrefill('individual-value-plot', [cont(5, 'a')], 'ws', 's');
    const m = filled(IvpState, p, { context: { cycle: 'dmaic', confidenceLevel: 90 } });
    assertEqual(m.confLevel, 90);
    const blank = filled(IvpState, { values: {} }, { context: { cycle: 'dmaic', confidenceLevel: 90 } });
    assertEqual(blank.confLevel, 90);
    assertEqual(blank.hasContent(), false);
  });

  test('pareto: die Vorbelegung ergibt Zeile x/y/g', () => {
    const r = (c) => ({ instanceId: 'ws', sheetId: 's', columnId: c });
    const two = buildPrefill('pareto', [cat(['a'], 'x'), cat(['b'], 'y')], 'ws', 's');
    assertEqual(two.target, 'pareto');
    const m2 = filled(ParetoState, two);
    assertDeepEqual(rowsOf(m2), [{ x: r('x'), y: null, g: r('y') }]);
    assertEqual(m2.aggregation, 'sum');
    assertDeepEqual(JSON.parse(JSON.stringify(m2.chart)), {});
    const one = buildPrefill('pareto', [cat(['a'], 'x')], 'ws', 's');
    const m1 = filled(ParetoState, one);
    assertDeepEqual(rowsOf(m1), [{ x: r('x'), y: null, g: null }]);
  });

  test('every target may be added in the phase of the caller', () => {
    const cols = [cont(30, 'a'), cont(30, 'b'), cat(['x'], 'g'), cat(['y'], 'h')];
    const targets = Object.keys(CHART_TYPE_TO_PREFILL).map((type) => buildPrefill(type, cols, 'ws', 's').target);
    assertDeepEqual(targets.filter((t) => !CALLER_PHASE_MODULES.includes(t)), []);
  });

  test('a prefill names no totals and no schema version: the target module decides', () => {
    const cols = [cont(30, 'a'), cont(30, 'b'), cat(['x'], 'g'), cat(['y'], 'h')];
    for (const type of Object.keys(CHART_TYPE_TO_PREFILL)) {
      const allowed = ['datasets', 'columnRef', 'chartTypeId', 'lambdaMode', 'stacked', 'chart'];
      assertDeepEqual(Object.keys(buildPrefill(type, cols, 'ws', 's').values).filter((k) => !allowed.includes(k)), [], type);
    }
  });
});
