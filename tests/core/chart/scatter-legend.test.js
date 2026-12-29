/**
 * D.Mike — Scatter chart type — legend entries of series.
 */
import { suite, test, assertDeepEqual, assertTrue } from '../../test-utils.js';
import ScatterChart from '../../../js/core/chart/types/scatter.js';

/** Draw a scatter chart, hand it to `fn`, clean up. */
function draw(config, fn) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '300px';
  document.body.appendChild(host);
  const chart = new ScatterChart(host, { showLegend: true, ...config }, { language: 'de' });
  try {
    chart.render();
    return fn(chart, host);
  } finally {
    chart.destroy();
    host.remove();
  }
}

const legendTexts = (host) => [...host.querySelectorAll('[data-legend-item]')].map((el) => el.textContent);

suite('ScatterChart — legend entries of series', () => {
  test('a series named "" has no legend entry', () => {
    const series = [
      { name: 'Data', x: [0, 10], y: [1, 2] },
      { name: '', x: [0, 10], y: [0, 3] },
    ];
    assertDeepEqual(draw({ series }, (_c, host) => legendTexts(host)), ['Data']);
  });

  test('a series named "" does not widen the legend', () => {
    const base = [{ name: 'Data', x: [0, 10], y: [1, 2] }];
    const labels = (series) => draw({ series }, (c) => c._getAllLegendLabels());
    assertDeepEqual(labels([...base, { name: '', x: [0, 10], y: [0, 3] }]), labels(base));
  });

  test('a series without a name keeps its fallback entry', () => {
    const series = [{ x: [0, 10], y: [1, 2] }];
    const texts = draw({ series }, (_c, host) => legendTexts(host));
    assertTrue(texts.length === 1, `one entry expected, got ${JSON.stringify(texts)}`);
  });

  test('a keyed series gives the legend key s:<key>, an unkeyed one keeps its label key', () => {
    const series = [
      { key: 'r1', name: 'Data', x: [0, 10], y: [1, 2] },
      { name: 'Other', x: [0, 10], y: [0, 3] },
    ];
    const entries = draw({ series }, (c) => c._legendEntries().map((e) => [e.label, e.key]));
    assertDeepEqual(entries, [['Data', 's:r1'], ['Other', 's:Other']]);
  });

  test('a hidden keyed entry stays hidden after a rename of its series', () => {
    const hiddenOf = (name) => draw({ series: [{ key: 'r1', name, x: [0, 10], y: [1, 2] }], legendHidden: ['s:r1'] },
      (_c, host) => legendTexts(host));
    assertDeepEqual(hiddenOf('Data'), []);
    assertDeepEqual(hiddenOf('Renamed'), []);
  });

  const line = (over = {}) => ({
    key: 'fit', name: 'Fit', color: 'transparent', stroke: 'transparent', markerSize: 0, x: [0, 10], y: [0, 3],
    connectLine: { show: true, dash: 'dash', width: 2, color: 'rgb(200, 0, 0)' }, ...over,
  });
  const item = (s) => draw({ series: [s] }, (c) => c._getLegendItems()[0]);

  test('a series drawn only as a line gets its line as legend symbol', () => {
    const it = item(line());
    assertDeepEqual([it.type, it.dash, it.width, it.label, it.key], ['line', 'dash', 2, 'Fit', 's:fit']);
    assertTrue(/200,\s*0,\s*0/.test(it.color), it.color);
    const strokes = draw({ series: [line()] }, (_c, host) => {
      const y = Number(host.querySelector('[data-legend-item]').getAttribute('x'));
      return [...host.querySelectorAll('line')].filter((l) => Number(l.getAttribute('x2')) === y - 6).map((l) => l.getAttribute('stroke-dasharray'));
    });
    assertDeepEqual(strokes, ['8,5']);
  });

  test('a visible marker colour, a marker size or a hidden line keeps the marker', () => {
    assertDeepEqual([
      item(line({ color: 'rgb(0, 0, 200)' })).type,
      item(line({ markerSize: 4 })).type,
      item(line({ connectLine: { show: false } })).type,
      item(line({ connectLine: undefined })).type,
    ], ['marker', 'marker', 'marker', 'marker']);
  });
});
