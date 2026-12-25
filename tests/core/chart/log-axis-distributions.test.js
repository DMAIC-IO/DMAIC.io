/**
 * Log10 value axis of the charts that show a distribution: boxplot, dot plot
 * and the series path of the histogram.
 */
import { suite, test, assertEqual, assertAlmostEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import Boxplot from '../../../js/core/chart/types/boxplot.js';
import DotPlot from '../../../js/core/chart/types/dot-plot.js';
import Histogram from '../../../js/core/chart/types/histogram.js';
import de from '../../../i18n/de.json' with { type: 'json' };

const i18n = {
  t(key) {
    const val = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), de);
    return typeof val === 'string' ? val : key;
  },
};

function mount(Type, config) {
  const host = document.createElement('div');
  host.style.width = '800px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new Type(host, config, { language: 'de', i18n });
  chart.render();
  return {
    host, chart,
    parts: (name) => [...host.querySelectorAll(`[data-part="${name}"]`)],
    editor: () => { chart._editorOpen = true; chart._buildEditor(); return chart._editorInner; },
    done: () => { chart.destroy(); host.remove(); },
  };
}
const num = (el, attr) => Number(el.getAttribute(attr));
/** No coordinate of the drawing is NaN or infinite. */
const clean = (m, label) => assertTrue(!/NaN|Infinity/.test(m.host.querySelector('svg').outerHTML), label);
const LOG_X = { xScale: 'log10' };
const LOG_Y = { yScale: 'log10' };
const SKEWED = [1, 2, 3, 5, 8, 13, 40, 90, 200, 5000];
const series = (values, extra = {}) => ({ name: 'A', values, visible: true, fillColor: '#88c', borderColor: '#33a', showNormalCurve: true, ...extra });

suite('log axis: which charts offer it', () => {
  test('boxplot on its value axis, dot plot on x, histogram on x with series only', () => {
    const groups = [{ name: 'A', values: SKEWED }];
    const cases = [
      [Boxplot, { groups }, { x: true, y: false }],
      [Boxplot, { groups, orientation: 'vertical' }, { x: false, y: true }],
      [DotPlot, { groups }, { x: true, y: false }],
      [Histogram, { series: [series(SKEWED)] }, { x: true, y: false }],
      [Histogram, { data: SKEWED }, { x: false, y: false }],
      [Histogram, { data: SKEWED, allowLogX: true }, { x: true, y: false }],
      [Histogram, { data: SKEWED, allowLogX: true, orientation: 'horizontal' }, { x: false, y: false }],
      [Histogram, { data: SKEWED, allowLogX: true, bins: [{ x0: 0, x1: 5, count: 3 }] }, { x: false, y: false }],
    ];
    for (const [Type, cfg, expected] of cases) {
      const m = mount(Type, cfg);
      assertDeepEqual(m.chart._logAxes(), expected);
      m.done();
    }
  });
});

suite('log axis: boxplot', () => {
  for (const orientation of ['horizontal', 'vertical']) {
    const axisFormat = orientation === 'vertical' ? LOG_Y : LOG_X;
    const attr = orientation === 'vertical' ? 'y1' : 'x1';

    test(`${orientation}: the median stands at its original value`, () => {
      const m = mount(Boxplot, { groups: [{ name: 'A', values: SKEWED }], orientation, axisFormat });
      const scale = orientation === 'vertical' ? m.chart._yScale : m.chart._xScale;
      assertAlmostEqual(num(m.parts('median')[0], attr), scale(10.5), 1e-6);
      assertEqual(m.parts('outlier').length, 2);
      clean(m, orientation);
      m.done();
    });

    test(`${orientation}: a whisker below 0 ends at the axis edge without a cap`, () => {
      const m = mount(Boxplot, { groups: [{ name: 'A', values: [-5, 0, 10, 20, 30, 40, 50] }], orientation, axisFormat });
      assertEqual(m.parts('whisker').length, 2);
      assertEqual(m.parts('whisker-cap').length, 1);
      const pa = m.chart._plotArea;
      assertAlmostEqual(num(m.parts('whisker')[0], attr), orientation === 'vertical' ? pa.y + pa.h : pa.x, 1e-6);
      clean(m, orientation);
      m.done();
    });

    test(`${orientation}: parts ≤ 0 are not drawn, the rest is`, () => {
      const m = mount(Boxplot, { groups: [{ name: 'A', values: [-9, -8, -7, -6, 10, 20] }, { name: 'B', values: [1, 2, 3] }], orientation, axisFormat });
      assertEqual(m.parts('median').length, 1, 'only the median of B');
      clean(m, orientation);
      const [x, y] = orientation === 'vertical' ? [0, 12] : [12, 0];
      const hit = m.chart._findNearby(x, y, 10)[0];
      assertTrue(Number.isFinite(hit.px) && Number.isFinite(hit.py), 'tooltip has a place');
      m.done();
    });
  }

  test('a positive median below all positive values stays inside the plot', () => {
    const m = mount(Boxplot, { groups: [{ name: 'A', values: [-9, -1, 2, 3] }], axisFormat: LOG_X });
    assertTrue(num(m.parts('median')[0], 'x1') >= m.chart._plotArea.x);
    m.done();
  });

  test('axis range above the box: no sliver of it at the edge', () => {
    const m = mount(Boxplot, { groups: [{ name: 'A', values: [-9, -8, -7, 1, 2, 3, 4, 900] }], axisFormat: LOG_X, axisRange: { xMin: 100 } });
    assertEqual(m.parts('box').length, 0);
    m.done();
  });

  test('no positive value: linear, everything is drawn', () => {
    const m = mount(Boxplot, { groups: [{ name: 'A', values: [-3, -2, -1] }], axisFormat: LOG_X });
    assertEqual(m.chart._axisScaleType('x'), 'linear');
    assertEqual(m.parts('median').length, 1);
    m.done();
  });
});

suite('log axis: dot plot', () => {
  test('stacks stand on their values, values ≤ 0 are missing', () => {
    const m = mount(DotPlot, { groups: [{ name: 'A', values: [-1, 0, 1, 10, 10, 1000] }], axisFormat: LOG_X });
    const xs = m.parts('dot').map((e) => num(e, 'cx'));
    assertEqual(xs.length, 4);
    assertEqual(xs.filter((x) => Math.abs(x - m.chart._xScale(10)) < 0.01).length, 2);
    clean(m, 'dot plot');
    m.done();
  });

  test('dense values: dots of neighbouring stacks do not overlap', () => {
    const values = Array.from({ length: 400 }, (_, i) => 10 ** (i / 100));
    const m = mount(DotPlot, { groups: [{ name: 'A', values }], axisFormat: LOG_X });
    const xs = [...new Set(m.parts('dot').map((e) => num(e, 'cx')))].sort((a, b) => a - b);
    const r = num(m.parts('dot')[0], 'r');
    for (let i = 1; i < xs.length; i++) assertTrue(xs[i] - xs[i - 1] >= 2 * r, `${xs[i] - xs[i - 1]} px`);
    m.done();
  });

  test('the mark at the bin width follows the scale while the editor stays open', () => {
    const m = mount(DotPlot, { groups: [{ name: 'A', values: [1, 10, 100] }], binWidth: 50 });
    const input = m.editor().querySelector('[data-ed="binWidth"]');
    assertEqual(input.getAttribute('aria-invalid'), null);
    m.chart.config.axisFormat = LOG_X;
    m.chart.render();
    assertEqual(input.getAttribute('aria-invalid'), 'true');
    m.chart.config.axisFormat = null;
    m.chart.render();
    assertEqual(input.getAttribute('aria-invalid'), null);
    m.done();
  });

  test('a bin width applies on the linear axis only; the field says so and keeps it', () => {
    const m = mount(DotPlot, { groups: [{ name: 'A', values: [1, 10, 100] }], binWidth: 50, axisFormat: LOG_X });
    assertEqual(m.chart._drawn.stacks.columns.length, 3);
    const input = m.editor().querySelector('[data-ed="binWidth"]');
    assertEqual(input.value, '50');
    assertEqual(input.title, de.chart.editor.dotPlot.binWidthLinearOnly);
    m.done();
  });
});

suite('log axis: histogram', () => {
  const bars = (m) => [...m.host.querySelectorAll('rect[data-series="0"][data-bin]')];

  test('bars are equally wide and count every positive value', () => {
    const values = [-1, 0, ...SKEWED];
    const m = mount(Histogram, { series: [series(values)], axisFormat: LOG_X, barGap: 0 });
    const widths = bars(m).map((b) => num(b, 'width'));
    for (const w of widths) assertAlmostEqual(w, widths[0], 1e-6);
    assertEqual(m.chart._seriesBins.bins[0].reduce((n, b) => n + b.count, 0), SKEWED.length);
    clean(m, 'histogram');
    m.done();
  });

  test('normal curve: expected count per class, its area matches the classes', () => {
    // Positive throughout, so nearly the whole distribution lies on the axis.
    const values = Array.from({ length: 200 }, (_, i) => 50 + 10 * Math.sin(i) + 5 * Math.sin(i * 2.3));
    const m = mount(Histogram, { series: [series(values)], axisFormat: LOG_X });
    const { logWidth } = m.chart._seriesBins;
    const pts = m.host.querySelector('[data-normal="0"]').getAttribute('d').split(/[ML]/).filter(Boolean)
      .map((p) => p.split(',').map(Number)).map(([x, y]) => [Math.log10(m.chart._xScaleInv(x)), m.chart._yScaleInv(y)]);
    let area = 0;
    for (let i = 1; i < pts.length; i++) area += (pts[i][0] - pts[i - 1][0]) * (pts[i][1] + pts[i - 1][1]) / 2;
    assertTrue(Math.abs(area / logWidth - 200) < 4, `area ${area / logWidth}`);
    m.done();
  });

  test('narrow data: bars stay visible, the curve never exceeds the number of values', () => {
    for (const step of [0.1, 0.01]) {
      const values = Array.from({ length: 8 }, (_, i) => 50.1 + i * step);
      const m = mount(Histogram, { series: [series(values)], axisFormat: LOG_X, barGap: 1 });
      const filled = bars(m).filter((b) => num(b, 'height') > 0);
      assertTrue(filled.length > 0 && filled.every((b) => num(b, 'width') >= 4), `step ${step}`);
      const ys = m.host.querySelector('[data-normal="0"]').getAttribute('d').split(/[ML]/).filter(Boolean)
        .map((p) => m.chart._yScaleInv(Number(p.split(',')[1])));
      const peak = Math.max(...ys);
      assertTrue(peak > 3 && peak <= 8.1, `step ${step}: peak ${peak}`);
      m.done();
    }
  });

  test('bin width of the data does not apply; back on linear it does', () => {
    const cfg = { series: [series(SKEWED)], binWidth: 1000 };
    const log = mount(Histogram, { ...cfg, axisFormat: LOG_X });
    assertTrue(log.chart._seriesBins.bins[0].length > 2);
    log.done();
    const lin = mount(Histogram, cfg);
    assertEqual(lin.chart._seriesBins.binWidth, 1000);
    lin.done();
  });

  test('Pareto line, box strip with values ≤ 0 and tooltip', () => {
    const m = mount(Histogram, { series: [series([-50, -40, 1, 2, 3, 40, 500])], axisFormat: LOG_X, pareto: true, boxplotStrip: true });
    clean(m, 'strip');
    const b = m.chart._seriesBins.bins[0].find((x) => x.count > 0);
    assertEqual(m.chart._findNearby(Math.sqrt(b.xMin * b.xMax), b.count / 2, 10).length, 1);
    m.done();
  });

  test('no positive value: linear classes', () => {
    const m = mount(Histogram, { series: [series([-3, -2, -1, 0])], axisFormat: LOG_X });
    assertTrue(bars(m).length > 0);
    clean(m, 'fallback');
    m.done();
  });
});

suite('log axis: histogram with density curves (data path)', () => {
  const bars = (m) => [...m.host.querySelectorAll('.chart-histogram__bar')];
  /** Spread like a lognormal distribution with μ = 1, σ = 0.8 (Box-Muller on a grid). */
  const LOGNORMAL = Array.from({ length: 400 }, (_, i) => {
    const u = (i + 0.5) / 400;
    const v = ((i * 0.6180339887) % 1);
    return Math.exp(1 + 0.8 * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v));
  });
  const pdf = (x) => Math.exp(-0.5 * ((Math.log(x) - 1) / 0.8) ** 2) / (x * 0.8 * Math.sqrt(2 * Math.PI));
  const curve = () => {
    const logPoints = Array.from({ length: 300 }, (_, i) => 10 ** (-2 + (i * 4.5) / 299)).map((x) => [x, pdf(x)]);
    return { points: [[0.01, pdf(0.01)], [300, pdf(300)]], logPoints, label: 'fit' };
  };
  /** Area below a polyline: decades × density per decade. */
  const areaOf = (m, line) => {
    const pts = line.getAttribute('points').trim().split(/\s+/).map((p) => p.split(',').map(Number))
      .map(([x, y]) => [Math.log10(m.chart._xScaleInv(x)), m.chart._yScaleInv(y)]);
    return pts.slice(1).reduce((sum, [x, y], i) => sum + ((x - pts[i][0]) * (y + pts[i][1])) / 2, 0);
  };
  const cfg = (extra) => ({ data: LOGNORMAL, allowLogX: true, axisFormat: LOG_X, ...extra });

  test('bars and curve of a distribution both enclose 1', () => {
    const m = mount(Histogram, cfg({ densityCurves: [curve()] }));
    assertEqual(m.chart._axisScaleType('x'), 'log10');
    const { bins, binWidth } = m.chart._resolveBins();
    assertAlmostEqual(bins.reduce((sum, b) => sum + b.density * binWidth, 0), 1, 1e-9);
    assertAlmostEqual(areaOf(m, m.host.querySelector('.chart-histogram__density-curve')), 1, 0.02);
    const widths = bars(m).map((b) => num(b, 'width'));
    for (const w of widths) assertAlmostEqual(w, widths[0], 1);
    clean(m, 'lognormal');
    m.done();
  });

  test('the normal curve encloses 1 where the distribution is positive', () => {
    const data = Array.from({ length: 200 }, (_, i) => 50 + 10 * Math.sin(i) + 5 * Math.sin(i * 2.3));
    const { mean, sd } = (() => {
      const mu = data.reduce((a, b) => a + b, 0) / data.length;
      return { mean: mu, sd: Math.sqrt(data.reduce((a, b) => a + (b - mu) ** 2, 0) / (data.length - 1)) };
    })();
    const m = mount(Histogram, cfg({ data, axisRange: { xMin: 10, xMax: 100 }, normalCurves: [{ mean, stdDev: sd, label: 'n' }] }));
    const line = [...m.host.querySelectorAll('polyline')][0];
    assertAlmostEqual(areaOf(m, line), 1, 0.02);
    m.done();
  });

  test('values ≤ 0 count in n: the bars enclose the share of the positive ones', () => {
    const m = mount(Histogram, cfg({ data: [-3, 0, ...SKEWED], showNormalCurve: true }));
    const { bins, binWidth } = m.chart._resolveBins();
    assertAlmostEqual(bins.reduce((sum, b) => sum + b.density * binWidth, 0), SKEWED.length / (SKEWED.length + 2), 1e-9);
    clean(m, 'values ≤ 0');
    m.done();
  });

  test('a curve without logPoints is drawn from its positive points', () => {
    const m = mount(Histogram, cfg({ densityCurves: [{ points: [[-1, 0.1], [0, 0.2], [1, 0.3], [5, 0.1], [20, 0.01]] }] }));
    assertEqual(m.host.querySelector('.chart-histogram__density-curve').getAttribute('points').trim().split(/\s+/).length, 3);
    clean(m, 'points');
    m.done();
  });

  test('without permission, or without a positive value, the axis stays linear', () => {
    for (const extra of [{ allowLogX: false }, { data: [-3, -2, -1, 0] }]) {
      const m = mount(Histogram, cfg({ showNormalCurve: true, ...extra }));
      assertEqual(m.chart._axisScaleType('x'), 'linear');
      clean(m, 'linear');
      m.done();
    }
  });

  test('one positive value and equal values: classes over the axis', () => {
    for (const data of [[5], [5, 5, 5], [-1, 5]]) {
      const m = mount(Histogram, cfg({ data, showNormalCurve: true }));
      assertTrue(bars(m).length > 0);
      clean(m, JSON.stringify(data));
      m.done();
    }
  });

  test('back to linear gives the picture from before', () => {
    /** Every element with its attributes and own text; ids are new with each drawing. */
    const picture = (m) => [...m.host.querySelectorAll('.dmike-chart-svg-wrap svg *')].map((el) => [
      el.tagName,
      ...[...el.attributes].filter((x) => x.name !== 'id').map((x) => `${x.name}=${x.value.replace(/url\([^)]*\)/g, 'url()')}`).sort(),
      el.children.length ? '' : el.textContent,
    ].join(' '));
    // Fixed size: the test host grows with the first drawing.
    const extra = { densityCurves: [curve()], showNormalCurve: true, axisFormat: null, chartWidth: 700, chartHeight: 300 };
    const m = mount(Histogram, cfg({ ...extra, allowLogX: false }));
    const before = picture(m);
    m.chart.config.allowLogX = true;
    m.chart.config.axisFormat = LOG_X;
    m.chart.render();
    assertTrue(picture(m).join() !== before.join(), 'the log axis changes the picture');
    m.chart.config.axisFormat = null;
    m.chart.render();
    const after = picture(m);
    before.forEach((el, i) => assertTrue(after[i] === el, `element ${i}: ${el} → ${after[i]}`));
    assertEqual(after.length, before.length);
    m.done();
  });
});
