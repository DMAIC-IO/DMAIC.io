/**
 * ChartBase `axisFormat`: log10 scale in the scale pipeline (ticks, inverse,
 * zoom, non-positive values, fallbacks, axis range, opt-in per type).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import ScatterChart from '../../../js/core/chart/types/scatter.js';
import BarChart from '../../../js/core/chart/types/bar.js';
import RunChart from '../../../js/core/chart/types/run-chart.js';
import ControlChart from '../../../js/core/chart/types/control-chart.js';
import ProbabilityPlotChart from '../../../js/core/chart/types/probability-plot.js';
import IndividualValuePlot from '../../../js/core/chart/types/individual-value-plot.js';
import de from '../../../i18n/de.json' with { type: 'json' };

/** Minimal i18n over the real German texts (returns the key when missing). */
const i18n = {
  t(key) {
    const val = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), de);
    return typeof val === 'string' ? val : key;
  },
};

function mount(cfg, Type = ScatterChart, context = { language: 'de' }) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new Type(host, { showLegend: false, ...cfg }, context);
  chart.render();
  return { host, chart };
}

const series = (y, extra = {}) => [{ name: 'A', x: y.map((_, i) => i + 1), y, ...extra }];
const LOG_Y = { yScale: 'log10' };

suite('ChartBase axis format', () => {
  test('log y: ticks are powers of ten', () => {
    const { host, chart } = mount({ series: series([1, 10, 100, 1000, 10000]), axisFormat: LOG_Y });
    assertEqual(JSON.stringify(chart._yTick.ticks), JSON.stringify([1, 10, 100, 1000, 10000]));
    chart.destroy(); host.remove();
  });

  test('inverse round-trip on log axis', () => {
    const { host, chart } = mount({ series: series([1, 10, 100, 1000, 10000]), axisFormat: LOG_Y });
    const back = chart._yScaleInv(chart._yScale(100));
    assertTrue(Math.abs(back - 100) < 1e-9, `got ${back}`);
    chart.destroy(); host.remove();
  });

  test('zoom state on log axis', () => {
    const { host, chart } = mount({ series: series([1, 10, 100, 1000, 10000]), axisFormat: LOG_Y });
    chart._viewState = { xMin: 0, xMax: 6, yMin: 10, yMax: 1000 };
    chart.render();
    assertEqual(chart._yTick.min, 10);
    assertEqual(chart._yTick.max, 1000);
    chart.destroy(); host.remove();
  });

  test('non-positive points skipped', () => {
    const { host, chart } = mount({ series: series([-1, 0, 10, 100]), axisFormat: LOG_Y });
    assertEqual(JSON.stringify(chart._nonPositiveCount('y')), JSON.stringify({ skipped: 2, positive: 2 }));
    assertEqual(host.querySelectorAll('svg circle').length, 2);
    chart.destroy(); host.remove();
  });

  test('no positive value → linear fallback', () => {
    const { host, chart } = mount({ series: series([-3, -1, 0]), axisFormat: LOG_Y });
    assertEqual(chart._axisScaleType('y'), 'linear');
    assertEqual(host.querySelectorAll('svg circle').length, 3);
    chart.destroy(); host.remove();
  });

  test('constant data on log axis', () => {
    const { host, chart } = mount({ series: series([5, 5, 5]), axisFormat: LOG_Y });
    assertEqual(chart._yTick.min, 1);
    assertEqual(chart._yTick.max, 10);
    chart.destroy(); host.remove();
  });

  test('axisRange side ≤ 0 ignored on log', () => {
    const { host, chart } = mount({
      series: series([1, 10, 100]), axisFormat: LOG_Y, axisRange: { yMin: 0, yMax: 1000 },
    });
    assertEqual(chart._yTick.max, 1000);
    assertTrue(chart._yTick.min > 0, `min ${chart._yTick.min}`);
    chart.destroy(); host.remove();
  });

  test('log not offered on bar', () => {
    const { host, chart } = mount({ categories: ['a'], groups: [{ name: 'A', values: [1] }] }, BarChart);
    assertEqual(JSON.stringify(chart._logAxes()), JSON.stringify({ x: false, y: false }));
    chart.destroy(); host.remove();
  });

  test('log x on scatter', () => {
    const { host, chart } = mount({
      series: [{ name: 'A', x: [1, 10, 100], y: [1, 2, 3] }], axisFormat: { xScale: 'log10' },
    });
    assertEqual(chart._axisScaleType('x'), 'log10');
    assertEqual(JSON.stringify(chart._xTick.ticks), JSON.stringify([1, 10, 100]));
    chart.destroy(); host.remove();
  });

  test('linear default unchanged', () => {
    const { host, chart } = mount({ series: series([1, 2, 3]) });
    assertEqual(chart._axisScaleType('y'), 'linear');
    assertEqual(chart._axisScaleType('x'), 'linear');
    chart.destroy(); host.remove();
  });

  test('scatter line breaks at skipped point', () => {
    const { host, chart } = mount({
      series: series([10, 20, -1, 100, 1000], { connectLine: { show: true } }), axisFormat: LOG_Y,
    });
    const lines = [...host.querySelectorAll('svg polyline')];
    assertEqual(lines.length, 2);
    assertTrue(lines.every((l) => !l.getAttribute('points').includes('NaN')), 'no NaN points');
    chart.destroy(); host.remove();
  });

  test('run chart line breaks at a value ≤ 0 on log y', () => {
    const { host, chart } = mount({ values: [10, 0, 100, 1000], median: 55, axisFormat: LOG_Y }, RunChart);
    const d = host.querySelector('path[data-part="line"]').getAttribute('d');
    assertEqual((d.match(/M/g) || []).length, 2, d);
    assertEqual(host.querySelectorAll('[data-part="point"]').length, 3);
    chart.destroy(); host.remove();
  });

  // ── Task 3: tick labels, exponent marker ──
  const xLabels = (host) => [...host.querySelectorAll('svg text.tick-label')]
    .filter((t) => t.getAttribute('text-anchor') === 'middle').map((t) => t.textContent);
  const bigX = (extra = {}) => ({ series: [{ name: 'A', x: [1e6, 2e6, 3e6, 4e6, 5e6], y: [1, 2, 3, 4, 5] }], ...extra });

  test('exponent 6 divides x labels and draws marker', () => {
    const { host, chart } = mount(bigX({ axisFormat: { xExp: 6 } }));
    const labels = xLabels(host);
    assertTrue(labels.includes('1') && labels.includes('5'), labels.join('|'));
    assertEqual(host.querySelector('svg .dmike-chart-axis-exp[data-axis="x"]').textContent, '×10⁶');
    chart.destroy(); host.remove();
  });

  test('decimals combine with exponent', () => {
    const de = mount(bigX({ axisFormat: { xExp: 6, xDec: 2 } }));
    const dl = xLabels(de.host);
    assertTrue(dl.includes('1,00') && dl.every((l) => /^-?\d+,\d{2}$/.test(l)), dl.join('|'));
    de.chart.destroy(); de.host.remove();
    const host = document.createElement('div');
    host.style.width = '600px'; host.style.height = '400px';
    document.body.appendChild(host);
    const chart = new ScatterChart(host, { showLegend: false, ...bigX({ axisFormat: { xExp: 6, xDec: 2 } }) }, { language: 'en' });
    chart.render();
    const el = xLabels(host);
    assertTrue(el.includes('1.00') && el.every((l) => /^-?\d+\.\d{2}$/.test(l)), el.join('|'));
    chart.destroy(); host.remove();
  });

  test('editor decimals win, clearing falls back', () => {
    const a = mount(bigX({ xDec: 0, axisFormat: { xDec: 2 } }));
    assertTrue(xLabels(a.host).every((l) => /,\d{2}$/.test(l)), xLabels(a.host).join('|'));
    a.chart.destroy(); a.host.remove();
    const b = mount(bigX({ xDec: 0, axisFormat: null }));
    assertTrue(xLabels(b.host).every((l) => !l.includes(',')), xLabels(b.host).join('|'));
    b.chart.destroy(); b.host.remove();
  });

  test('no marker when ticks hidden', () => {
    const { host, chart } = mount({ series: series([1000, 2000, 3000]), showYTicks: false, axisFormat: { yExp: 3 } });
    assertEqual(host.querySelector('svg .dmike-chart-axis-exp[data-axis="y"]'), null);
    chart.destroy(); host.remove();
  });

  test('y exponent draws y marker and divides y labels', () => {
    const { host, chart } = mount({ series: series([1000, 2000, 3000]), axisFormat: { yExp: 3 } });
    assertEqual(host.querySelector('svg .dmike-chart-axis-exp[data-axis="y"]').textContent, '×10³');
    const yl = [...host.querySelectorAll('svg text.tick-label')]
      .filter((t) => t.getAttribute('text-anchor') === 'end').map((t) => t.textContent);
    assertTrue(yl.includes('2') && !yl.some((l) => l.includes('000')), yl.join('|'));
    chart.destroy(); host.remove();
  });

  test('marker in export', () => {
    const { host, chart } = mount(bigX({ axisFormat: { xExp: 6 } }));
    assertTrue(chart.toSVGString().includes('×10⁶'), 'export has marker');
    chart.destroy(); host.remove();
  });

  test('xTickFormat wins', () => {
    const { host, chart } = mount(bigX({ xTickFormat: (v) => `T${v}`, axisFormat: { xExp: 6 } }));
    const labels = xLabels(host);
    assertTrue(labels.length > 0 && labels.every((l) => l.startsWith('T')), labels.join('|'));
    assertEqual(host.querySelector('svg .dmike-chart-axis-exp'), null);
    chart.destroy(); host.remove();
  });

  // ── Task 4: editor rows ──
  const openEditor = (chart) => {
    chart._editorOpen = true;
    chart._buildEditor();
    return chart._editorInner;
  };
  const fmtEl = (inner, key) => inner.querySelector(`[data-axis-format="${key}"]`);
  const setFmt = (inner, key, value) => {
    const el = fmtEl(inner, key);
    el.value = value;
    el.dispatchEvent(new Event('change'));
    return el;
  };
  const hintText = (inner, axis) => {
    const el = inner.querySelector(`.dmike-chart-ed-hint[data-axis-format-hint="${axis}"]`);
    return el && !el.hidden ? el.textContent : null;
  };

  test('scatter editor shows scale select per axis', () => {
    const { host, chart } = mount({ series: series([1, 2, 3]) });
    const inner = openEditor(chart);
    assertTrue(fmtEl(inner, 'xScale') !== null, 'xScale');
    assertTrue(fmtEl(inner, 'yScale') !== null, 'yScale');
    chart.destroy(); host.remove();
  });

  test('bar editor shows no scale select', () => {
    const { host, chart } = mount({ categories: ['a', 'b'], groups: [{ name: 'A', values: [1, 2] }] }, BarChart);
    const inner = openEditor(chart);
    assertEqual(inner.querySelector('[data-axis-format$="Scale"]'), null);
    assertEqual(fmtEl(inner, 'xDec'), null);
    assertTrue(fmtEl(inner, 'yDec') !== null, 'yDec');
    assertTrue(fmtEl(inner, 'yExp') !== null, 'yExp');
    chart.destroy(); host.remove();
  });

  test('setting exponent writes axisFormat and resets zoom', () => {
    const { host, chart } = mount({ series: series([1000, 2000, 3000]) });
    const edits = [];
    chart._onLabelEdit = (k, v) => edits.push([k, v]);
    const inner = openEditor(chart);
    chart._viewState = { xMin: 0, xMax: 1, yMin: 0, yMax: 1 };
    setFmt(inner, 'yExp', '6');
    assertDeepEqual(chart.config.axisFormat, { yExp: 6 });
    assertEqual(chart._viewState, null);
    assertTrue(edits.some(([k]) => k === 'axisFormat'), JSON.stringify(edits));
    chart.destroy(); host.remove();
  });

  test('clearing all fields writes null', () => {
    const { host, chart } = mount({ series: series([1, 2, 3]), axisFormat: { yExp: 3, xDec: 1 } });
    const inner = openEditor(chart);
    setFmt(inner, 'yExp', '');
    setFmt(inner, 'xDec', '');
    assertEqual(chart.config.axisFormat, null);
    chart.destroy(); host.remove();
  });

  test('scale select writes and clears the scale', () => {
    const { host, chart } = mount({ series: series([1, 10, 100]) });
    const inner = openEditor(chart);
    setFmt(inner, 'yScale', 'log10');
    assertDeepEqual(chart.config.axisFormat, { yScale: 'log10' });
    setFmt(inner, 'yScale', 'linear');
    assertEqual(chart.config.axisFormat, null);
    chart.destroy(); host.remove();
  });

  test('invalid decimals rejected', () => {
    const { host, chart } = mount({ series: series([1, 2, 3]), axisFormat: { yDec: 2 } });
    const inner = openEditor(chart);
    for (const bad of ['11', '1,5', '-1']) {
      const el = setFmt(inner, 'yDec', bad);
      assertTrue(el.classList.contains('dmike-chart-ed-input--invalid'), `${bad} marked`);
      assertDeepEqual(chart.config.axisFormat, { yDec: 2 });
    }
    const el = setFmt(inner, 'yDec', '3');
    assertTrue(!el.classList.contains('dmike-chart-ed-input--invalid'), 'valid clears mark');
    assertDeepEqual(chart.config.axisFormat, { yDec: 3 });
    const exp = setFmt(inner, 'yExp', '16');
    assertTrue(exp.classList.contains('dmike-chart-ed-input--invalid'), 'exp 16 marked');
    chart.destroy(); host.remove();
  });

  test('non-positive hint', () => {
    const ctx = { language: 'de', i18n };
    const a = mount({ series: series([-1, 0, 10]), axisFormat: LOG_Y }, ScatterChart, ctx);
    assertEqual(hintText(openEditor(a.chart), 'y'), '2 Werte ≤ 0 werden nicht dargestellt');
    a.chart.destroy(); a.host.remove();
    const b = mount({ series: series([-1, 0]), axisFormat: LOG_Y }, ScatterChart, ctx);
    assertEqual(hintText(openEditor(b.chart), 'y'), 'Kein positiver Wert – Achse bleibt linear');
    b.chart.destroy(); b.host.remove();
    const c = mount({ series: series([-1, 0, 10]) }, ScatterChart, ctx);
    const inner = openEditor(c.chart);
    assertEqual(hintText(inner, 'y'), null);
    setFmt(inner, 'yScale', 'log10');
    assertEqual(hintText(inner, 'y'), '2 Werte ≤ 0 werden nicht dargestellt');
    c.chart.destroy(); c.host.remove();
  });

  test('xTickFormat hides x format fields', () => {
    const { host, chart } = mount({ series: series([1, 2, 3]), xTickFormat: (v) => `T${v}` });
    const inner = openEditor(chart);
    assertEqual(fmtEl(inner, 'xDec'), null);
    assertEqual(fmtEl(inner, 'xExp'), null);
    assertTrue(fmtEl(inner, 'yDec') !== null, 'yDec stays');
    chart.destroy(); host.remove();
  });
  // ── Final review fixes ──
  const plotEvent = (chart, fx, fy, extra = {}) => {
    const pa = chart._plotArea;
    const rect = chart._svgWrap.getBoundingClientRect();
    return {
      clientX: rect.left + pa.x + pa.w * fx, clientY: rect.top + pa.y + pa.h * fy,
      button: 0, deltaY: -1, preventDefault() {}, ...extra,
    };
  };
  const yAtFraction = (chart, fy) => chart._yScaleInv(chart._plotArea.y + chart._plotArea.h * fy);

  test('first wheel zoom keeps the value under the cursor (log y)', () => {
    const { host, chart } = mount({ series: series([2, 30, 400, 8000]), axisFormat: LOG_Y });
    const before = yAtFraction(chart, 0.25);
    chart._onWheel(plotEvent(chart, 0.5, 0.25));
    const after = yAtFraction(chart, 0.25);
    assertTrue(Math.abs(Math.log10(after) - Math.log10(before)) < 1e-6, `${before} → ${after}`);
    chart.destroy(); host.remove();
  });

  test('pan start without movement keeps the drawn domain (log y)', () => {
    const { host, chart } = mount({ series: series([2, 30, 400, 8000]), axisFormat: LOG_Y });
    const top = yAtFraction(chart, 0);
    const bottom = yAtFraction(chart, 1);
    chart._interactionMode = 'pan';
    const e = plotEvent(chart, 0.5, 0.5);
    chart._onMouseDown(e);
    chart._onGlobalMouseMove(e);
    chart._onGlobalMouseUp(e);
    assertTrue(Math.abs(Math.log10(yAtFraction(chart, 0) / top)) < 1e-6, `top ${top} → ${yAtFraction(chart, 0)}`);
    assertTrue(Math.abs(Math.log10(yAtFraction(chart, 1) / bottom)) < 1e-6, 'bottom');
    chart.destroy(); host.remove();
  });

  test('run chart: positive median alone does not switch to log', () => {
    const { host, chart } = mount({ values: [-2, -1, 0], median: 5, axisFormat: LOG_Y }, RunChart);
    assertEqual(chart._axisScaleType('y'), 'linear');
    chart.destroy(); host.remove();
  });

  test('control chart: hint counts data points, limits still widen the axis', () => {
    const { host, chart } = mount({
      values: [10, 20, 30], cl: 20, ucl: 500, lcl: -5, axisFormat: LOG_Y,
    }, ControlChart);
    assertDeepEqual(chart._nonPositiveCount('y'), { skipped: 0, positive: 3 });
    assertTrue(chart._yTick.max >= 500, `max ${chart._yTick.max}`);
    chart.destroy(); host.remove();
  });

  test('probability plot offers no y format fields', () => {
    const { host, chart } = mount({ series: [{ name: 'A', values: [1, 2, 3, 4, 5] }] }, ProbabilityPlotChart);
    assertEqual(chart._formatAxes().y, false);
    const inner = openEditor(chart);
    assertEqual(fmtEl(inner, 'yDec'), null);
    assertEqual(fmtEl(inner, 'yExp'), null);
    assertTrue(fmtEl(inner, 'xDec') !== null, 'xDec');
    chart.destroy(); host.remove();
  });

  test('scale type is computed once per render, not per point', () => {
    const y = Array.from({ length: 300 }, (_, i) => (i % 2 ? -1 : i + 1));
    const { host, chart } = mount({ series: series(y), axisFormat: LOG_Y });
    let calls = 0;
    const orig = chart._axisValues.bind(chart);
    chart._axisValues = (a) => { calls += 1; return orig(a); };
    chart.render();
    assertTrue(calls < 30, `${calls} calls`);
    chart.destroy(); host.remove();
  });

  test('log axis bounds survive very many values', () => {
    const { host, chart } = mount({ series: series([1, 10, 100]), axisFormat: LOG_Y });
    const n = 300000;
    const y = new Array(n);
    for (let i = 0; i < n; i++) y[i] = (i % 1000) + 1;
    chart.config.series = series(y);
    chart._scaleTypes = null;
    const b = chart._getAxisBounds();
    assertEqual(b.yMin, 1);
    assertEqual(b.yMax, 1000);
    chart.destroy(); host.remove();
  });

  test('log axis pads the scale domain, ticks stay decades', () => {
    const { host, chart } = mount({ series: series([1, 10, 100, 1000, 10000]), axisFormat: LOG_Y });
    assertEqual(JSON.stringify(chart._yTick.ticks), JSON.stringify([1, 10, 100, 1000, 10000]));
    const pa = chart._plotArea;
    assertTrue(chart._yScale(1) < pa.y + pa.h - 1, `y(1)=${chart._yScale(1)}`);
    assertTrue(chart._yScale(10000) > pa.y + 1, `y(10000)=${chart._yScale(10000)}`);
    chart.destroy(); host.remove();
  });

  test('deep log zoom still has tick labels', () => {
    const { host, chart } = mount({ series: series([1, 10, 100, 1000, 10000]), axisFormat: LOG_Y });
    chart._viewState = { xMin: 0, xMax: 6, yMin: 21, yMax: 29 };
    chart.render();
    const t = chart._yTick.ticks;
    assertTrue(t.length >= 2 && t.every((v) => v >= 21 && v <= 29), JSON.stringify(t));
    chart.destroy(); host.remove();
  });

  test('no cap on a whisker end clipped by the log axis', () => {
    const errorBars = { show: true, yMode: 'relative', yMinus: [5, 5, 5], xMode: 'relative', xMinus: [5, 5, 5] };
    const { host, chart } = mount({
      series: [{ name: 'A', x: [1, 10, 100], y: [1, 10, 100], errorBars }],
      axisFormat: { xScale: 'log10', yScale: 'log10' },
    });
    // Point 1 is clipped on both axes (1 - 5 <= 0): whisker only; points 2 and 3: whisker + cap.
    assertEqual(host.querySelectorAll('line.chart-error-bar').length, 2 * (1 + 2 + 2));
    chart.destroy(); host.remove();
  });

  test('IVP tooltip anchor stays finite when the group mean is <= 0 on log y', () => {
    const { host, chart } = mount({ groups: [{ name: 'G', values: [-5, 1, 2] }], axisFormat: LOG_Y }, IndividualValuePlot);
    const hits = chart._findNearby(0, 1, 10);
    assertEqual(hits.length, 1);
    assertTrue(Number.isFinite(hits[0].py), `py=${hits[0].py}`);
    chart.destroy(); host.remove();
  });
});
