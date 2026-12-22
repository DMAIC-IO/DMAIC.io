/**
 * ChartBase `axisRange`: user-set axis min/max from the chart editor.
 * A set side pins the axis exactly; an empty side keeps the module value or
 * the automatic range.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import ScatterChart from '../../../js/core/chart/types/scatter.js';
import BoxplotChart from '../../../js/core/chart/types/boxplot.js';
import ProbabilityPlotChart from '../../../js/core/chart/types/probability-plot.js';
import ControlChart from '../../../js/core/chart/types/control-chart.js';

function mount(cfg, Type = ScatterChart) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new Type(host, cfg, { language: 'de' });
  chart.render();
  return { host, chart };
}

function openEditor(chart) {
  chart._editorOpen = true;
  chart._buildEditor();
  return chart._editorInner;
}

/** Set an axis range input and fire its change event. */
function setInput(inner, key, value) {
  const inp = inner.querySelector(`input[data-axis-range="${key}"]`);
  inp.value = value;
  inp.dispatchEvent(new Event('change'));
  return inp;
}

const SERIES = [{ name: 'A', x: [3, 97], y: [1, 2] }];
const NEG = [{ name: 'A', x: [60, 90], y: [-1.3, 0.6] }];

suite('ChartBase axis range', () => {
  test('no axisRange keeps the nice-rounded automatic range', () => {
    const { host, chart } = mount({ series: SERIES });
    assertTrue(chart._xTick.min <= 0, `min ${chart._xTick.min}`);
    assertTrue(chart._xTick.max >= 100, `max ${chart._xTick.max}`);
    chart.destroy(); host.remove();
  });

  test('a set x side is pinned exactly, the other stays automatic', () => {
    const { host, chart } = mount({ series: SERIES, axisRange: { xMin: 7 } });
    assertEqual(chart._xTick.min, 7);
    assertTrue(chart._xTick.max >= 97, `max ${chart._xTick.max}`);
    assertTrue(chart._xTick.ticks.every((t) => t >= 7), chart._xTick.ticks.join(','));
    chart.destroy(); host.remove();
  });

  test('both y sides pinned exactly', () => {
    const { host, chart } = mount({ series: SERIES, axisRange: { yMin: 0, yMax: 5 } });
    assertEqual(chart._yTick.min, 0);
    assertEqual(chart._yTick.max, 5);
    chart.destroy(); host.remove();
  });

  test('user side wins over the module-supplied yMin', () => {
    const { host, chart } = mount({ series: SERIES, yMin: -10, axisRange: { yMin: 0.5 } });
    assertEqual(chart._yTick.min, 0.5);
    chart.destroy(); host.remove();
  });

  test('empty user side keeps the module-supplied value', () => {
    const { host, chart } = mount({ series: SERIES, yMin: -10, yMax: 10, axisRange: { yMax: 4 } });
    assertTrue(chart._yTick.min <= -10, `min ${chart._yTick.min}`);
    assertEqual(chart._yTick.max, 4);
    chart.destroy(); host.remove();
  });

  test('a non-increasing range is ignored for that axis only', () => {
    const { host, chart } = mount({ series: SERIES, axisRange: { xMin: 50, xMax: 10, yMax: 3 } });
    assertTrue(chart._xTick.min <= 0 && chart._xTick.max >= 100, `${chart._xTick.min}..${chart._xTick.max}`);
    assertEqual(chart._yTick.max, 3);
    chart.destroy(); host.remove();
  });

  test('zoom state wins over the axis range while zoomed', () => {
    const { host, chart } = mount({ series: SERIES, axisRange: { xMin: 0, xMax: 100 } });
    chart._viewState = { xMin: 20, xMax: 40, yMin: 1, yMax: 2 };
    chart.render();
    assertTrue(chart._xTick.min >= 15 && chart._xTick.max <= 45, `${chart._xTick.min}..${chart._xTick.max}`);
    chart.destroy(); host.remove();
  });

  test('pinned y range gets more than two ticks', () => {
    const { host, chart } = mount({ series: NEG, axisRange: { yMin: -1.4, yMax: 0.7 } });
    const ticks = chart._yTick.ticks;
    assertTrue(ticks.length >= 4, ticks.join(','));
    assertTrue(ticks.every((t) => t >= -1.4 && t <= 0.7), ticks.join(','));
    chart.destroy(); host.remove();
  });

  test('yStep sets the tick step', () => {
    const { host, chart } = mount({ series: NEG, axisRange: { yMin: -1.4, yMax: 0.7, yStep: 0.5 } });
    assertDeepEqual(chart._yTick.ticks, [-1, -0.5, 0, 0.5]);
    assertEqual(chart._stepIgnored.y, false);
    chart.destroy(); host.remove();
  });

  test('too small step falls back and flags', () => {
    const { host, chart } = mount({ series: NEG, axisRange: { yMin: -1.4, yMax: 0.7, yStep: 0.001 } });
    assertEqual(chart._stepIgnored.y, 'tooSmall');
    assertTrue(chart._yTick.ticks.length <= 12, chart._yTick.ticks.join(','));
    chart.destroy(); host.remove();
  });

  test('ticks near 1000 keep exact labels', () => {
    const series = [{ name: 'A', x: [1, 2], y: [999.6, 1001] }];
    const { host, chart } = mount({ series, axisRange: { yMin: 999.5, yMax: 1001, yStep: 0.5 } });
    const drawn = [...chart._svg.querySelectorAll('text.tick-label')]
      .filter((el) => el.getAttribute('text-anchor') === 'end').map((el) => el.textContent);
    assertDeepEqual(drawn, ['999,5', '1.000,0', '1.000,5', '1.001,0']);
    assertDeepEqual(chart._getYAxisLabels().labels, drawn);
    chart.destroy(); host.remove();
  });

  test('step on a log axis is ignored', () => {
    const series = [{ name: 'A', x: [1, 2, 3], y: [1, 10, 1000] }];
    const a = mount({ series, axisFormat: { yScale: 'log10' } });
    const b = mount({ series, axisFormat: { yScale: 'log10' }, axisRange: { yStep: 0.5 } });
    assertDeepEqual(b.chart._yTick.ticks, a.chart._yTick.ticks);
    a.chart.destroy(); a.host.remove(); b.chart.destroy(); b.host.remove();
  });

  test('the density cap widens the range only where automatic ticks are labelled', () => {
    // −2.6…2.6: step 1 fits, but is denser than the cap allows on 150 px.
    const span = (cfg) => {
      const { host, chart } = mount({ series: [{ name: 'A', x: [1, 2], y: [-2.6, 2.6] }], ...cfg });
      const { min, max } = chart._drawnTicks('y', { xMin: 1, xMax: 2, yMin: -2.6, yMax: 2.6 }, 150);
      chart.destroy(); host.remove();
      return [min, max];
    };
    assertDeepEqual(span({}), [-4, 4]);
    assertDeepEqual(span({ showYTicks: false }), [-3, 3]);
    assertDeepEqual(span({ yTicks: [-2, 0, 2] }), [-3, 3]);
  });

  test('module yTicks win over the step', () => {
    const { host, chart } = mount({ series: NEG, yTicks: [0, 0.5], axisRange: { yStep: 0.1 } });
    assertDeepEqual(chart._yTick.ticks, [0, 0.5]);
    chart.destroy(); host.remove();
  });

  test('y labels measured equal labels drawn', () => {
    const { host, chart } = mount({ series: NEG, axisRange: { yMin: -1.4, yMax: 0.7, yStep: 0.25 } });
    const drawn = chart._yTick.ticks.map((v) => chart._axisTickLabel(v, 'y'));
    assertDeepEqual(chart._getYAxisLabels().labels, drawn);
    chart.destroy(); host.remove();
  });

  test('automatic y labels measured equal labels drawn', () => {
    const { host, chart } = mount({ series: NEG });
    const drawn = chart._yTick.ticks.map((v) => chart._axisTickLabel(v, 'y'));
    assertDeepEqual(chart._getYAxisLabels().labels, drawn);
    chart.destroy(); host.remove();
  });

  /** Labels drawn left of the plot, from the SVG. */
  const drawnYLabels = (chart) => [...chart._svg.querySelectorAll('text.tick-label')]
    .filter((el) => el.getAttribute('text-anchor') === 'end').map((el) => el.textContent);

  test('y labels measured equal labels drawn on an axis with a floor', () => {
    const { host, chart } = mount({ values: [0.001, 0.004, 0.002, 0.006], cl: 0.003, ucl: 0.009, lcl: 0, yMin: null }, ControlChart);
    // Lower the data bound so the automatic range starts below the floor.
    chart._getAxisBounds = () => ({ xMin: 1, xMax: 4, yMin: -0.002, yMax: 0.01 });
    chart.render();
    assertEqual(chart._yAxisFloor(), 0);
    assertTrue(chart._yTick.ticks.every((t) => t >= 0), chart._yTick.ticks.join(','));
    assertDeepEqual(chart._getYAxisLabels().labels, drawnYLabels(chart));
    chart.destroy(); host.remove();
  });

  test('y labels measured equal labels drawn on a zoomed log axis', () => {
    const series = [{ name: 'A', x: [1, 2, 3], y: [1, 10, 100000] }];
    const { host, chart } = mount({ series, axisFormat: { yScale: 'log10' } });
    for (const [yMin, yMax] of [[20, 3000], [20, 40]]) {
      chart._viewState = { xMin: 1, xMax: 3, yMin, yMax };
      chart.render();
      assertDeepEqual(chart._getYAxisLabels().labels, drawnYLabels(chart));
    }
    chart.destroy(); host.remove();
  });

  test('module yTicks outside the set range are neither drawn nor measured', () => {
    const { host, chart } = mount({ series: NEG, yTicks: [0, 0.5, 100000], axisRange: { yMin: -1, yMax: 1 } });
    assertDeepEqual(chart._getYAxisLabels().labels, drawnYLabels(chart));
    chart.destroy(); host.remove();
  });

  test('axisRange is an editor key (persisted per module instance)', () => {
    assertTrue(ScatterChart.editorKeys.includes('axisRange'));
  });
});

suite('ChartBase axis range editor', () => {
  test('numeric axes get six inputs', () => {
    const { host, chart } = mount({ series: SERIES });
    const inner = openEditor(chart);
    for (const k of ['xMin', 'xMax', 'xStep', 'yMin', 'yMax', 'yStep']) {
      assertTrue(!!inner.querySelector(`input[data-axis-range="${k}"]`), k);
    }
    chart.destroy(); host.remove();
  });

  test('an edit writes axisRange, re-renders and notifies', () => {
    let calls = 0;
    const { host, chart } = mount({ series: SERIES, onEditorChange: () => { calls++; } });
    const inner = openEditor(chart);
    setInput(inner, 'yMax', '5');
    assertEqual(chart.config.axisRange.yMax, 5);
    assertEqual(chart._yTick.max, 5);
    assertTrue(calls >= 1, 'notified');
    chart.destroy(); host.remove();
  });

  test('clearing a field removes the side', () => {
    const { host, chart } = mount({ series: SERIES, axisRange: { yMax: 5, xMin: 1 } });
    const inner = openEditor(chart);
    assertEqual(inner.querySelector('input[data-axis-range="yMax"]').value, '5');
    setInput(inner, 'yMax', '');
    assertTrue(!('yMax' in chart.config.axisRange), JSON.stringify(chart.config.axisRange));
    assertEqual(chart.config.axisRange.xMin, 1);
    chart.destroy(); host.remove();
  });

  test('clearing the last field resets axisRange to null', () => {
    const { host, chart } = mount({ series: SERIES, axisRange: { yMax: 5 } });
    setInput(openEditor(chart), 'yMax', '');
    assertEqual(chart.config.axisRange, null);
    chart.destroy(); host.remove();
  });

  test('min >= max marks both inputs invalid', () => {
    const { host, chart } = mount({ series: SERIES });
    const inner = openEditor(chart);
    setInput(inner, 'xMin', '50');
    setInput(inner, 'xMax', '10');
    const lo = inner.querySelector('input[data-axis-range="xMin"]');
    const hi = inner.querySelector('input[data-axis-range="xMax"]');
    assertTrue(lo.classList.contains('dmike-chart-ed-input--invalid'), 'xMin invalid');
    assertTrue(hi.classList.contains('dmike-chart-ed-input--invalid'), 'xMax invalid');
    assertTrue(!inner.querySelector('input[data-axis-range="yMin"]').classList.contains('dmike-chart-ed-input--invalid'));
    chart.destroy(); host.remove();
  });

  test('step edit writes axisRange and re-renders', () => {
    const { host, chart } = mount({ series: NEG, axisRange: { yMin: -1.4, yMax: 0.7 } });
    setInput(openEditor(chart), 'yStep', '0,5');
    assertEqual(chart.config.axisRange.yStep, 0.5);
    assertDeepEqual(chart._yTick.ticks, [-1, -0.5, 0, 0.5]);
    chart.destroy(); host.remove();
  });

  test('step <= 0 is rejected', () => {
    const { host, chart } = mount({ series: NEG, axisRange: { yMax: 1 } });
    const inp = setInput(openEditor(chart), 'yStep', '0');
    assertTrue(inp.classList.contains('dmike-chart-ed-input--invalid'), 'marked');
    assertEqual(inp.title, 'stepInvalid');
    assertDeepEqual(chart.config.axisRange, { yMax: 1 });
    chart.destroy(); host.remove();
  });

  test('too small step shows the hint', () => {
    const { host, chart } = mount({ series: NEG, axisRange: { yMin: -1.4, yMax: 0.7 } });
    const inp = setInput(openEditor(chart), 'yStep', '0,001');
    assertEqual(chart.config.axisRange.yStep, 0.001);
    assertEqual(inp.title, 'stepTooSmall');
    setInput(chart._editorInner, 'yStep', '0,5');
    assertTrue(!inp.classList.contains('dmike-chart-ed-input--invalid'), 'hint cleared');
    chart.destroy(); host.remove();
  });

  test('too large step shows its hint', () => {
    const { host, chart } = mount({ series: NEG, axisRange: { yMin: -1.4, yMax: 0.7 } });
    const inp = setInput(openEditor(chart), 'yStep', '10');
    assertEqual(chart._stepIgnored.y, 'tooLarge');
    assertEqual(inp.title, 'stepTooLarge');
    assertTrue(chart._yTick.ticks.length >= 2, chart._yTick.ticks.join(','));
    chart.destroy(); host.remove();
  });

  test('a stored too-small step shows the hint when the editor opens', () => {
    const { host, chart } = mount({ series: NEG, axisRange: { yMin: -1.4, yMax: 0.7, yStep: 0.001 } });
    const inp = openEditor(chart).querySelector('input[data-axis-range="yStep"]');
    assertEqual(inp.title, 'stepTooSmall');
    chart.destroy(); host.remove();
  });

  test('log axis has no step field', () => {
    const series = [{ name: 'A', x: [1, 2, 3], y: [1, 10, 1000] }];
    const { host, chart } = mount({ series, axisFormat: { yScale: 'log10' } });
    const inner = openEditor(chart);
    assertTrue(!inner.querySelector('input[data-axis-range="yStep"]'), 'no y step');
    assertTrue(!!inner.querySelector('input[data-axis-range="xStep"]'), 'x step');
    chart.destroy(); host.remove();
  });

  test('switching the scale adds and removes the step field at once', () => {
    const series = [{ name: 'A', x: [1, 2, 3], y: [1, 10, 1000] }];
    const { host, chart } = mount({ series, axisRange: { yStep: 200 } });
    const inner = openEditor(chart);
    const step = () => inner.querySelector('input[data-axis-range="yStep"]');
    const scale = inner.querySelector('select[data-axis-format="yScale"]');
    const set = (v) => { scale.value = v; scale.dispatchEvent(new Event('change')); };
    assertEqual(step().value, '200');
    set('log10');
    assertEqual(step(), null);
    assertTrue(!!inner.querySelector('input[data-axis-range="xStep"]'), 'x keeps its field');
    set('linear');
    assertEqual(step().value, '200');
    // Same place as before: right below min and max.
    assertTrue(!!step().closest('.dmike-chart-ed-inline-row').previousElementSibling.querySelector('[data-axis-range="yMin"]'), 'below min/max');
    chart.destroy(); host.remove();
  });

  test('the step hint follows a zoom while the editor is open', () => {
    const { host, chart } = mount({ series: NEG, axisRange: { yMin: -1.4, yMax: 0.7, yStep: 0.5 } });
    const inp = openEditor(chart).querySelector('input[data-axis-range="yStep"]');
    assertEqual(inp.title, '');
    chart._viewState = { xMin: 60, xMax: 90, yMin: 0.1, yMax: 0.3 };
    chart.render();
    assertEqual(inp.title, 'stepTooLarge');
    chart._viewState = null;
    chart.render();
    assertEqual(inp.title, '');
    chart.destroy(); host.remove();
  });

  test('clearing the step removes the key', () => {
    const { host, chart } = mount({ series: NEG, axisRange: { yStep: 0.5 } });
    setInput(openEditor(chart), 'yStep', '');
    assertEqual(chart.config.axisRange, null);
    chart.destroy(); host.remove();
  });

  test('an edit resets the zoom', () => {
    const { host, chart } = mount({ series: SERIES });
    chart._viewState = { xMin: 20, xMax: 40, yMin: 1, yMax: 2 };
    setInput(openEditor(chart), 'xMin', '0');
    assertEqual(chart._viewState, null);
    chart.destroy(); host.remove();
  });

  test('horizontal boxplot: only the x (value) axis gets inputs', () => {
    const { host, chart } = mount({ groups: [{ name: 'A', values: [1, 2, 3, 4, 5] }] }, BoxplotChart);
    const inner = openEditor(chart);
    assertTrue(!!inner.querySelector('input[data-axis-range="xMin"]'), 'x');
    assertTrue(!inner.querySelector('input[data-axis-range="yMin"]'), 'no y');
    chart.destroy(); host.remove();
  });

  test('probability plot: no y inputs (transformed axis)', () => {
    const { host, chart } = mount({ series: [{ name: 'A', values: [1, 2, 3, 4, 5] }] }, ProbabilityPlotChart);
    const inner = openEditor(chart);
    assertTrue(!!inner.querySelector('input[data-axis-range="xMin"]'), 'x');
    assertTrue(!inner.querySelector('input[data-axis-range="yMin"]'), 'no y');
    chart.destroy(); host.remove();
  });
});
