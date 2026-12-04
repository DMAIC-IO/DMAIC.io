/**
 * D.Mike — Scatter chart type — filled areas (`config.fills`).
 */
import { suite, test, assertEqual, assertTrue, assertClose, assertDeepEqual } from '../../test-utils.js';
import ScatterChart from '../../../js/core/chart/types/scatter.js';

const RED = 'rgba(200,0,0,0.25)';
const BLUE = 'rgba(0,0,200,0.40)';
const fill = (extra = {}) => ({ series: 'A', to: 'value', value: 0, zone: 'all', color: RED, ...extra });

/** Draw a scatter chart, hand it to `fn`, clean up. */
function draw(config, fn) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '300px';
  document.body.appendChild(host);
  const chart = new ScatterChart(host, {
    series: [
      { name: 'A', x: [0, 5, 10], y: [4, -4, 4] },
      { name: 'B', x: [0, 10], y: [6, 6] },
    ],
    ...config,
  }, { language: 'de' });
  try {
    chart.render();
    return fn(chart, [...host.querySelectorAll('.chart-fill')]);
  } finally {
    chart.destroy();
    host.remove();
  }
}
const ys = (p) => p.getAttribute('points').trim().split(/\s+/).map((pt) => Number(pt.split(',')[1]));
const zones = (els) => [...new Set(els.map((e) => e.dataset.zone))].sort();

suite('Scatter type — filled areas', () => {
  test('an area between two series is drawn in its colour, below the grid', () => {
    draw({ fills: [fill({ to: 'series', toSeries: 'B' })] }, (chart, els) => {
      assertEqual(els.length, 1);
      assertEqual(els[0].getAttribute('fill'), RED);
      assertEqual(els[0].dataset.fill, '0');
      const groups = [...chart._svg.children];
      const own = groups.findIndex((g) => g.contains(els[0]));
      const grid = groups.findIndex((g, i) => i !== own && g.tagName === 'g' && g.querySelector('line'));
      assertTrue(own >= 0 && own < grid, `fill group ${own} before grid group ${grid}`);
    });
  });

  test('zone chooses the sides and their colours', () => {
    const at = (zone) => draw({ fills: [fill({ zone, colorBelow: BLUE })] },
      (_c, els) => ({ zones: zones(els), colors: [...new Set(els.map((e) => e.getAttribute('fill')))] }));
    assertDeepEqual(at('all'), { zones: ['above', 'below'], colors: [RED] });
    assertDeepEqual(at('above'), { zones: ['above'], colors: [RED] });
    assertDeepEqual(at('below'), { zones: ['below'], colors: [RED] });
    assertDeepEqual(at('split'), { zones: ['above', 'below'], colors: [RED, BLUE] });
  });

  test('hidden areas and hidden or missing series draw nothing', () => {
    const count = (f, extra = {}) => draw({ fills: [f], ...extra }, (_c, els) => els.length);
    assertEqual(count(fill({ hidden: true })), 0);
    assertEqual(count(fill({ series: 'X' })), 0);
    assertEqual(count(fill(), { series: [{ name: 'A', visible: false, x: [0, 1], y: [1, 1] }, { name: 'B', x: [0, 1], y: [1, 2] }] }), 0);
  });

  test('an area never extends the axis range', () => {
    const series = [{ name: 'A', x: [0, 10], y: [50, 60] }];
    const domain = (fills) => draw({ series, fills }, (c) => ({ ...c._yDomain }));
    assertTrue(domain([]).min > 0);
    assertDeepEqual(domain([fill()]), domain([]));
  });

  test('on a log axis the value 0 ends at the lower border', () => {
    draw({
      series: [{ name: 'A', x: [1, 2, 3], y: [10, 100, 1000] }],
      axisFormat: { yScale: 'log10' }, fills: [fill()],
    }, (chart, els) => {
      assertEqual(els.length, 1);
      assertTrue(ys(els[0]).every(Number.isFinite));
      assertClose(Math.max(...ys(els[0])), chart._plotArea.y + chart._plotArea.h, 0.01);
    });
  });

  test('top and bottom end at the plot borders', () => {
    const edge = (to, pick) => draw({ fills: [fill({ to })] }, (c, els) => [pick(...els.flatMap(ys)), c._plotArea]);
    const [top, pa] = edge('top', Math.min);
    assertClose(top, pa.y, 0.01);
    const [bottom, pb] = edge('bottom', Math.max);
    assertClose(bottom, pb.y + pb.h, 0.01);
  });

  test('the x range limits the area', () => {
    draw({ fills: [fill({ to: 'bottom', xMin: 2, xMax: 4 })] }, (c, els) => {
      const xs = els.flatMap((p) => p.getAttribute('points').trim().split(/\s+/).map((pt) => Number(pt.split(',')[0])));
      assertClose(Math.min(...xs), c._xScale(2), 0.01);
      assertClose(Math.max(...xs), c._xScale(4), 0.01);
    });
  });

  test('a renamed series keeps its area', () => {
    const series = [{ name: 'New', key: 'A', x: [0, 10], y: [4, 4] }];
    assertEqual(draw({ series, fills: [fill()] }, (_c, els) => els.length), 1);
  });

  test('only a named area that is drawn has a legend entry', () => {
    const keys = (f) => draw({ fills: [f] }, (c) => c._legendEntries().filter((e) => e.key.startsWith('f:')).map((e) => [e.type, e.label, e.key]));
    assertDeepEqual(keys(fill({ label: 'Gewinn' })), [['rect', 'Gewinn', 'f:Gewinn']]);
    assertDeepEqual(keys(fill()), []);
    assertDeepEqual(keys(fill({ label: 'Gewinn', series: 'X' })), []);
  });

  test('the legend is wide enough for the name of an area', () => {
    const label = 'Ein sehr langer Name einer eingefärbten Fläche';
    draw({ fills: [fill({ label })] }, (c) => assertTrue(c._getAllLegendLabels().includes(label)));
  });
});
