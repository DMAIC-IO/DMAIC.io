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
});
