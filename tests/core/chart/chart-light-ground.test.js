/**
 * D.Mike — A chart with a light background of its own (`config.bgColor`) in the
 * dark theme: it is drawn in the colours of the light theme, in every chart type.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { PALETTE } from '../../../js/core/chart/chart-data-prep.js';
import { CHART_COLORS_RGBA, BORDER_COLORS } from '../../../js/core/chart/chart-colors.js';

const DAY = 86400000;
const T0 = Date.UTC(2020, 0, 1);
const VALUES = [9.1, 9.6, 9.8, 10, 10.1, 10.2, 10.4, 10.9, 11.3, 14];
const GROUPS = [{ name: 'A', values: VALUES }, { name: 'B', values: VALUES.map((v) => v + 1) }];
const strip = (operator, values) => ({ operator, values, mean: (values[0] + values[1]) / 2 });
const level = (name, values) => ({ level: name, values, mean: (values[0] + values[1]) / 2 });
const colored = (key) => PALETTE.slice(0, 3).map((color, i) => ({ name: `S${i}`, [key]: key === 'values' ? [5, 3] : 5, color }));
const REF = [{ dir: 'v', value: 10, label: 'T', color: 'var(--color-accent)', showLabel: true }];

/** One small configuration per chart type. @type {Record<string, () => object>} */
const CONFIGS = {
  bar: () => ({ categories: ['A', 'B'], groups: colored('values') }),
  boxplot: () => ({ groups: GROUPS }),
  contour: () => ({ grid: [[2, 3, 4], [1, 2, 3], [0, 1, 2]], xRange: [0, 2], yRange: [0, 2], points: [{ x: 1, y: 1, z: 2 }], showDataPoints: true }),
  'control-chart': () => ({ values: VALUES, cl: [10], ucl: [13], lcl: [7], violationIndices: [9] }),
  'cumulative-cost': () => ({
    mode: 'cumulative', isEmpty: false, moneyPts: [{ t: T0, v: 0 }, { t: T0 + DAY, v: 100 }], hoursPts: [{ t: T0, v: 0 }, { t: T0 + DAY, v: 2 }],
    peakMoney: 100, peakHours: 2, moneyUnit: '€', hoursUnit: 'h', xDomain: { min: T0, max: T0 + DAY, minT: T0, maxT: T0 + DAY },
    ticks: [T0, T0 + DAY], tickLabels: ['a', 'b'], now: T0 + DAY / 2, showToday: true, todayLabel: 'Heute',
    layout: { padL: 60, padR: 60, padT: 30, padB: 30 },
  }),
  'dot-plot': () => ({ groups: GROUPS }),
  'gage-run-chart': () => ({ panels: [{ part: 'P1', series: [strip('A', [10, 12]), strip('B', [20, 22])] }], operators: ['A', 'B'], refValue: 16 }),
  gantt: () => ({
    isEmpty: false, tasks: [{ start: T0, end: T0 + DAY, label: 'Alpha', status: 'done', startDate: '', endDate: '', responsible: '' }],
    xDomain: { minT: T0, maxT: T0 + 2 * DAY }, ticks: [T0], tickLabels: ['a'], stepDays: 1, now: T0 + DAY, showToday: true, todayLabel: 'Heute',
    clientWidth: 900, layout: { labelW: 220, padL: 8, padR: 16, padT: 30, padB: 24, rowH: 26 },
  }),
  heatmap: () => ({ xCategories: ['a', 'b'], yCategories: ['c'], cells: [[1, NaN]] }),
  histogram: () => ({ data: VALUES, showNormalCurve: true, barColor: 'var(--color-accent)', normalCurveColor: 'var(--color-info)', moduleRefLines: REF }),
  'individual-value-plot': () => ({ groups: GROUPS, showMedian: true, connectMeans: true, showOverallMean: true }),
  'interval-stack': () => ({ xDomain: [494, 506], reference: { value: 500, label: 'μ' }, rows: [{ segments: [{ lo: 498, hi: 502, hit: true }] }] }),
  mosaic: () => ({ categories: ['A', 'B'], groups: colored('values') }),
  'multi-vari': () => ({
    panels: [{ panelLevel: 'N1', groups: [{ level: 'F', mean: 16, series: [level('1', [10, 12]), level('2', [20, 22])] }] }],
    seriesLevels: ['1', '2'], refValue: 16, refLabel: 'M', sharedYMin: 10, sharedYMax: 22,
  }),
  'node-diagram': () => ({
    nodes: [{ id: 'a', x: 40, y: 30, w: 100, h: 50, lines: [{ text: 'A' }] }, { id: 'b', x: 200, y: 120, w: 100, h: 40, lines: [{ text: 'B', muted: true }] }],
    links: [{ from: 'a', to: 'b' }],
  }),
  pareto: () => ({ items: colored('value') }),
  pie: () => ({ slices: colored('value') }),
  'probability-plot': () => ({ series: [{ name: 'A', values: VALUES, color: 'var(--color-accent)' }] }),
  'run-chart': () => ({ values: VALUES, median: 10.15 }),
  scatter: () => ({ series: [{ name: 'A', x: [1, 2, 3], y: [2, 4, 3], color: 'var(--color-accent)' }], refLines: [{ ...REF[0], value: 2 }] }),
  trend: () => ({
    isEmpty: false, series: [{ sid: 'H', name: 'H', color: 'var(--color-accent)', points: [{ x: 0, y: 2 }, { x: 1, y: 5 }] }],
    xLabels: [{ date: 'a', name: 'S1' }, { date: 'b', name: 'S2' }], xCount: 2, yDomain: [0, 9], layout: { padT: 30, padR: 30, padB: 55, padL: 45 },
  }),
};
const SERIES_HISTOGRAM = {
  series: [0, 1].map((i) => ({ name: `R${i}`, values: GROUPS[i].values, fillColor: CHART_COLORS_RGBA[i], borderColor: BORDER_COLORS[i], showNormalCurve: true, pattern: 'diagonal' })),
  showBoxplot: true,
};

const TYPES = {};
for (const type of Object.keys(CONFIGS)) TYPES[type] = (await import(`../../../js/core/chart/types/${type}.js`)).default;

/** Draw a chart in a theme and hand it to `fn`. @param {'light'|'dark'} theme @param {string} type @param {object} config @param {(chart: any) => any} fn */
function draw(theme, type, config, fn) {
  const root = document.documentElement;
  const before = root.dataset.theme;
  root.dataset.theme = theme;
  const host = document.createElement('div');
  host.style.width = '900px';
  host.style.height = '480px';
  document.body.appendChild(host);
  const chart = new TYPES[type](host, { showLegend: true, ...config }, { language: 'de' });
  try {
    chart.render();
    assertEqual(chart._renderErrorEl, null, `${type} did not draw`);
    return fn(chart);
  } finally {
    chart.destroy();
    host.remove();
    if (before === undefined) delete root.dataset.theme; else root.dataset.theme = before;
  }
}

/**
 * What the chart shows: every drawn element with its attributes and its painted
 * colours (a stylesheet may set them). Ids of a chart are numbered, so they are cut.
 */
function drawing(chart) {
  return [...chart._svg.querySelectorAll('*')].map((el) => {
    const s = getComputedStyle(el);
    const attrs = [...el.attributes].map((a) => `${a.name}=${a.value}`).join(' ').replace(/[\w-]*-\d+(-\w+)*(?=\)|\s|$)/g, '#');
    return `${el.tagName} ${attrs} ${s.fill} ${s.stroke} ${s.stopColor}`.replace(/url\([^)]*\)/g, 'url');
  });
}
const sketch = (chart) => drawing(chart).join('\n');
/** First element that differs, for the message. */
const firstDifference = (a, b) => { const i = a.findIndex((line, k) => line !== b[k]); return i < 0 ? '' : `${a[i]}  <>  ${b[i]}`; };

suite('Chart with a light background of its own', () => {
  const cases = [...Object.entries(CONFIGS), ['histogram', () => SERIES_HISTOGRAM, 'histogram with series']];
  for (const [type, config, title = type] of /** @type {any[]} */ (cases)) {
    test(`${title}: the dark theme draws it like the light theme`, () => {
      const cfg = () => ({ ...config(), bgColor: '#ffffff' });
      const light = draw('light', type, cfg(), drawing);
      const dark = draw('dark', type, cfg(), drawing);
      assertTrue(light.length > 1, 'nothing drawn');
      assertEqual(firstDifference(dark, light), '');
    });
  }

  test('without a background of its own a chart keeps the dark colours', () => {
    const dark = draw('dark', 'pareto', CONFIGS.pareto(), (c) => [c._textColors().primary, c._svg.innerHTML.includes('rgb(143, 188, 230)')]);
    assertDeepEqual(dark, ['#f5f5f7', true]);
  });

  test('a dark or barely tinted background keeps the dark colours', () => {
    for (const bgColor of ['#000000', '#2c2c2e', 'rgba(255,255,255,0.1)']) {
      const html = draw('dark', 'pareto', { ...CONFIGS.pareto(), bgColor }, (c) => c._svg.innerHTML);
      assertTrue(html.includes('rgb(143, 188, 230)'), bgColor);
    }
  });

  test('removing the background brings the dark colours back', () => {
    const [on, off] = draw('dark', 'pareto', { ...CONFIGS.pareto(), bgColor: '#fff8e1' }, (c) => {
      const first = sketch(c);
      c.config.bgColor = null;
      c.render();
      return [first, sketch(c)];
    });
    assertTrue(on.includes('rgb(44, 95, 138)') && !on.includes('rgb(143, 188, 230)'), 'light palette with the background');
    assertTrue(off.includes('rgb(143, 188, 230)') && !off.includes('rgb(44, 95, 138)'), 'dark palette without it');
  });

  test('a colour picked by the user stays as it is', () => {
    const html = draw('dark', 'pareto', { items: [{ name: 'A', value: 5, color: 'rgb(1, 2, 3)' }], bgColor: '#ffffff' }, (c) => c._svg.innerHTML);
    assertTrue(html.includes('rgb(1, 2, 3)'));
  });

  test('the exported SVG holds the light colours', () => {
    const svg = draw('dark', 'pareto', { ...CONFIGS.pareto(), bgColor: '#ffffff' }, (c) => c.toSVGString());
    assertTrue(svg.includes('rgb(44, 95, 138)') && !svg.includes('rgb(143, 188, 230)'));
    assertEqual(svg.match(/.{0,60}var\(.{0,40}/)?.[0] ?? '', '');
  });

  test('the editor offers the colour the chart shows', () => {
    const color = draw('dark', 'control-chart', { ...CONFIGS['control-chart'](), bgColor: '#ffffff' }, (c) => c._editorDescriptors()[0].getColor());
    assertEqual(color, 'rgb(0, 102, 204)');
  });

  test('the popout window draws the same colours, variables of the container included', () => {
    const items = [{ name: 'A', value: 5, color: 'var(--own)' }, { name: 'B', value: 3, color: PALETTE[0] }];
    const html = draw('dark', 'pareto', { items, bgColor: '#ffffff' }, (c) => {
      c.container.style.setProperty('--own', 'rgb(1, 2, 3)');
      c._openPopout();
      c.render();
      const drawn = c._svg.innerHTML;
      document.querySelector('.dmike-chart-popout-close').click();
      return drawn;
    });
    assertTrue(html.includes('rgb(1, 2, 3)') && html.includes('rgb(44, 95, 138)'));
    assertEqual(document.querySelector('.dmike-chart-popout-overlay'), null);
  });

  test('page colours outside the chart stay dark', () => {
    const color = draw('dark', 'pareto', { ...CONFIGS.pareto(), bgColor: '#ffffff' }, (c) => getComputedStyle(c._tooltip.parentElement).getPropertyValue('--color-bg-primary').trim());
    assertEqual(color, '#1c1c1e');
  });
});
