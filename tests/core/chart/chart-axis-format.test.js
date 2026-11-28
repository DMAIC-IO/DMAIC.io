/**
 * ChartBase `axisFormat`: log10 scale in the scale pipeline (ticks, inverse,
 * zoom, non-positive values, fallbacks, axis range, opt-in per type).
 */
import { suite, test, assertEqual, assertTrue } from '../../test-utils.js';
import ScatterChart from '../../../js/core/chart/types/scatter.js';
import BarChart from '../../../js/core/chart/types/bar.js';
import RunChart from '../../../js/core/chart/types/run-chart.js';

function mount(cfg, Type = ScatterChart) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new Type(host, { showLegend: false, ...cfg }, { language: 'de' });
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
});
