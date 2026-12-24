/**
 * Unit tests for chart-suggestion domain/prefill.js (Diagrammtyp → Zielmodul-Vorbelegung).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { buildPrefill, MODULE_PREFILL } from '../../js/modules/chart-suggestion/domain/prefill.js';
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

  test('dot-plot: one row per value column with the group, loads as the current form', () => {
    const p = buildPrefill('dot-plot', [cont(10, 'a'), cat(['x', 'y'], 'g')], 'ws', 's');
    assertEqual(p.target, 'dot-plot');
    const m = DotPlotState.fromJSON(p.state);
    assertDeepEqual(JSON.parse(JSON.stringify(m.datasets)), [{
      value: { instanceId: 'ws', sheetId: 's', columnId: 'a' },
      group: { instanceId: 'ws', sheetId: 's', columnId: 'g' },
      group2: null, group3: null, id: p.state.datasets[0].id,
    }]);
    assertEqual(typeof p.state.datasets[0].id, 'string');
    assertEqual(buildPrefill('dot-plot', [cont(5, 'a'), cont(5, 'b')], 'ws', 's').state.datasets.length, 2);
    assertEqual(buildPrefill('dot-plot', [cat(['x'], 'g')], 'ws', 's'), null);
  });

  test('scatter → xy-plot mit zwei Bezügen', () => {
    const p = buildPrefill('scatter', [cont(10, 'a'), cont(10, 'b')], 'ws', 's');
    assertEqual(p.target, 'xy-plot');
    assertDeepEqual(p.state.datasets[0].xRef, { instanceId: 'ws', sheetId: 's', columnId: 'a' });
    assertEqual(p.state.datasets[0].yRef.columnId, 'b');
    assertEqual(p.state.datasets[0].groupRef, null);
  });

  test('scatter → xy-plot: die Vorbelegung lädt über die Migration als Zeile x/y', () => {
    const p = buildPrefill('scatter', [cont(10, 'a'), cont(10, 'b')], 'ws', 's');
    const m = XyState.fromJSON(p.state);
    assertDeepEqual(JSON.parse(JSON.stringify(m.datasets)), [{
      x: { instanceId: 'ws', sheetId: 's', columnId: 'a' },
      y: { instanceId: 'ws', sheetId: 's', columnId: 'b' },
      group: null,
      size: null,
      errorBars: { mode: 'none' },
      id: p.state.datasets[0].id,
    }]);
  });

  test('scatter → xy-plot: the prefilled row carries an id, and it survives the migration', () => {
    const p = buildPrefill('scatter', [cont(10, 'a'), cont(10, 'b')], 'ws', 's');
    const { id } = p.state.datasets[0];
    assertTrue(typeof id === 'string' && id !== '', `id expected, got ${id}`);
    assertEqual(XyState.fromJSON(p.state).datasets[0].id, id);
  });

  test('histogram → every prefilled row carries its own id, and it survives the migration', () => {
    const p = buildPrefill('histogram', [cont(20, 'a'), cont(20, 'b')], 'ws', 's');
    const ids = p.state.datasets.map((d) => d.id);
    assertTrue(ids.every((id) => typeof id === 'string' && id !== '') && ids[0] !== ids[1], JSON.stringify(ids));
    assertDeepEqual(HistogramState.fromJSON(p.state).datasets.map((d) => d.id), ids);
  });

  test('scatter mit einer stetigen Spalte → null', () => {
    assertEqual(buildPrefill('scatter', [cont(10, 'a')], 'ws', 's'), null);
  });

  test('histogram → datasets mit valueRef', () => {
    const p = buildPrefill('histogram', [cont(20, 'a')], 'ws', 's');
    assertEqual(p.target, 'histogram');
    assertEqual(p.state.datasets[0].valueRef.columnId, 'a');
  });

  test('bar mit 1 stetig + 1 kategorial: die Vorbelegung lädt über die Migration als Zeile x/y', () => {
    const r = (c) => ({ instanceId: 'ws', sheetId: 's', columnId: c });
    const p = buildPrefill('bar', [cont(10, 'y'), cat(['A', 'B'], 'g')], 'ws', 's');
    assertEqual(p.target, 'bar');
    const m = BarState.fromJSON(p.state);
    assertDeepEqual(JSON.parse(JSON.stringify(m.datasets)), [{ x: r('g'), y: r('y'), g: null }]);
    assertEqual(m.aggregation, 'mean');
    assertEqual(m.stacked, false);
  });

  test('bar mit 2 kategorial → gestapelt nach der Migration', () => {
    const r = (c) => ({ instanceId: 'ws', sheetId: 's', columnId: c });
    const p = buildPrefill('bar', [cat(['X'], 'a'), cat(['P'], 'b')], 'ws', 's');
    const m = BarState.fromJSON(p.state);
    assertDeepEqual(JSON.parse(JSON.stringify(m.datasets)), [{ x: r('a'), y: null, g: r('b') }]);
    assertEqual(m.stacked, true);
  });

  test('mosaic braucht 2 kategoriale; die Vorbelegung lädt über die Migration als Zeile x/g', () => {
    assertEqual(buildPrefill('mosaic', [cat(['X'], 'a')], 'ws', 's'), null);
    const p = buildPrefill('mosaic', [cat(['X'], 'a'), cat(['P'], 'b')], 'ws', 's');
    assertEqual(p.target, 'mosaic');
    const m = MosaicState.fromJSON(p.state);
    const r = (c) => ({ instanceId: 'ws', sheetId: 's', columnId: c });
    assertDeepEqual(JSON.parse(JSON.stringify(m.datasets)), [{ x: r('a'), g: r('b') }]);
    assertDeepEqual(JSON.parse(JSON.stringify(m.chart)), {});
  });

  test('heatmap mit 1 stetig + 2 kategorial → Mittelwert; die Vorbelegung lädt über die Migration als Zeile x/g/v', () => {
    const r = (c) => ({ instanceId: 'ws', sheetId: 's', columnId: c });
    const p = buildPrefill('heatmap', [cont(10, 'y'), cat(['A'], 'a'), cat(['P'], 'b')], 'ws', 's');
    assertEqual(p.target, 'heatmap');
    const m = HeatmapState.fromJSON(p.state);
    assertDeepEqual(JSON.parse(JSON.stringify(m.datasets)), [{ x: r('b'), g: r('a'), v: r('y') }]);
    assertEqual(m.aggregation, 'mean');
  });

  test('run-chart: die Vorbelegung lädt über die Migration als columnRef mit Vorgabe-α', () => {
    const p = buildPrefill('run-chart', [cont(10, 'a')], 'ws', 's');
    assertEqual(p.target, 'run-chart');
    const m = RunChartState.fromJSON(p.state);
    assertDeepEqual(JSON.parse(JSON.stringify(m.columnRef)), { instanceId: 'ws', sheetId: 's', columnId: 'a' });
    assertEqual(m.alpha, 0.05);
  });

  test('die probability-plot-Vorbelegung lädt über die Migration als Zeile valueRef/groupRef', () => {
    const p = buildPrefill('probability-plot', [cont(10, 'a')], 'ws', 's');
    assertEqual(p.target, 'probability-plot');
    const m = ProbabilityPlotState.fromJSON(p.state);
    assertDeepEqual(JSON.parse(JSON.stringify(m.datasets)), [
      { valueRef: { instanceId: 'ws', sheetId: 's', columnId: 'a' }, groupRef: null },
    ]);
  });

  test('transformed-imr-chart: die Vorbelegung lädt über die Migration als columnRef mit Modus auto', () => {
    const p = buildPrefill('transformed-imr-chart', [cont(30, 'a')], 'ws', 's');
    assertEqual(p.target, 'transformed-imr-chart');
    const m = TransformedImrState.fromJSON(p.state);
    assertDeepEqual(JSON.parse(JSON.stringify(m.columnRef)), { instanceId: 'ws', sheetId: 's', columnId: 'a' });
    assertEqual(m.lambdaMode, 'auto');
    assertEqual(m.lambdaManual, 0);
  });

  test('control-chart: die Vorbelegung lädt über die Migration als Bezug mit I-MR; mit Datumsspalte → null', () => {
    const p = buildPrefill('control-chart', [cont(30, 'a')], 'ws', 's');
    assertEqual(p.target, 'control-chart');
    const m = ControlChartState.fromJSON(p.state);
    assertDeepEqual(JSON.parse(JSON.stringify(m.columnRef)), { instanceId: 'ws', sheetId: 's', columnId: 'a' });
    assertEqual(m.chartTypeId, 'i-mr');
    assertEqual(m.subgroupSize, 1);
    const d = col('d', 'date', ['2026-01-02', '2026-01-01']);
    assertEqual(buildPrefill('control-chart', [d, cont(2, 'a')], 'ws', 's'), null);
  });

  test('boxplot/ivp: ein Gruppenbezug je Reihe; die boxplot-Vorbelegung lädt über die Migration als Zeilen value/group', () => {
    const r = (c) => ({ instanceId: 'ws', sheetId: 's', columnId: c });
    const p = buildPrefill('boxplot', [cont(5, 'a'), cont(5, 'b'), cat(['x'], 'g')], 'ws', 's');
    assertEqual(p.target, 'boxplot');
    const m = BoxplotState.fromJSON(p.state);
    assertDeepEqual(JSON.parse(JSON.stringify(m.datasets)), [
      { value: r('a'), group: r('g') },
      { value: r('b'), group: r('g') },
    ]);
    const q = buildPrefill('individual-value-plot', [cont(5, 'a')], 'ws', 's');
    assertEqual(q.target, 'individual-value-plot');
    assertEqual(q.state.groupRefs[0], null);
  });

  test('individual-value-plot: die Vorbelegung lädt über die Migration als Zeilen value/group', () => {
    const p = buildPrefill('individual-value-plot', [cont(5, 'a'), cont(5, 'b'), cat(['x'], 'g')], 'ws', 's');
    const m = IvpState.fromJSON(p.state);
    const r = (c) => ({ instanceId: 'ws', sheetId: 's', columnId: c });
    assertDeepEqual(JSON.parse(JSON.stringify(m.datasets)), [
      { value: r('a'), group: r('g'), group2: null, group3: null },
      { value: r('b'), group: r('g'), group2: null, group3: null },
    ]);
    const q = buildPrefill('individual-value-plot', [cont(5, 'a')], 'ws', 's');
    assertDeepEqual(JSON.parse(JSON.stringify(IvpState.fromJSON(q.state).datasets)), [
      { value: r('a'), group: null, group2: null, group3: null },
    ]);
  });

  test('individual-value-plot: die Vorbelegung folgt dem Konfidenzniveau der Einstellung', () => {
    const p = buildPrefill('individual-value-plot', [cont(5, 'a')], 'ws', 's');
    const m = IvpState.fromJSON(p.state, { context: { cycle: 'dmaic', confidenceLevel: 90 } });
    assertEqual(m.confLevel, 90);
    const blank = IvpState.fromJSON({ ...p.state, seriesRefs: [] }, { context: { cycle: 'dmaic', confidenceLevel: 90 } });
    assertEqual(blank.confLevel, 90);
    assertEqual(blank.hasContent(), false);
  });

  test('pareto: die Vorbelegung lädt über die Migration als Zeile x/y/g', () => {
    const r = (c) => ({ instanceId: 'ws', sheetId: 's', columnId: c });
    const two = buildPrefill('pareto', [cat(['a'], 'x'), cat(['b'], 'y')], 'ws', 's');
    assertEqual(two.target, 'pareto');
    const m2 = ParetoState.fromJSON(two.state);
    assertDeepEqual(JSON.parse(JSON.stringify(m2.datasets)), [{ x: r('x'), y: null, g: r('y') }]);
    assertEqual(m2.aggregation, 'sum');
    assertDeepEqual(JSON.parse(JSON.stringify(m2.chart)), {});
    const one = buildPrefill('pareto', [cat(['a'], 'x')], 'ws', 's');
    const m1 = ParetoState.fromJSON(one.state);
    assertDeepEqual(JSON.parse(JSON.stringify(m1.datasets)), [{ x: r('x'), y: null, g: null }]);
  });
});
