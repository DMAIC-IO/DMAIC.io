/**
 * Scatter chart: the fitted line of a series (`series.fitLine`).
 */
import { suite, test, assertEqual, assertTrue } from '../../test-utils.js';
import ScatterChart from '../../../js/core/chart/types/scatter.js';

const FIT = { slope: 2, xMean: 2, yMean: 4, xMin: 1, xMax: 3 };

/** Render one scatter chart; the host is removed by the caller. */
function mount(series, extra = {}) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '300px';
  document.body.appendChild(host);
  const chart = new ScatterChart(host, { series, ...extra }, { language: 'de' });
  chart.render();
  const lines = () => [...host.querySelectorAll('.chart-fit-line')];
  const points = (el) => el.getAttribute('points').split(' ').map((p) => p.split(',').map(Number));
  return { host, chart, lines, points };
}
const S = (over = {}) => ({ name: 'A', x: [1, 2, 3], y: [1, 5, 6], color: 'rgb(10, 20, 30)', fitLine: FIT, ...over });

suite('scatter: fitted line', () => {
  test('from the smallest to the largest x, dashed, in the series colour', () => {
    const m = mount([S()]);
    assertEqual(m.lines().length, 1);
    const [line] = m.lines();
    const pts = m.points(line);
    const [a, b] = [pts[0], pts.at(-1)];
    assertTrue(Math.abs(a[0] - m.chart._xScale(1)) < 0.01 && Math.abs(a[1] - m.chart._yScale(2)) < 0.01, 'start');
    assertTrue(Math.abs(b[0] - m.chart._xScale(3)) < 0.01 && Math.abs(b[1] - m.chart._yScale(6)) < 0.01, 'end');
    assertEqual(line.getAttribute('stroke'), 'rgb(10, 20, 30)');
    assertTrue(!!line.getAttribute('stroke-dasharray'), 'dashed');
    m.host.remove();
  });

  test('none without fitLine and none for a hidden series', () => {
    const m = mount([S({ fitLine: undefined }), S({ name: 'B', visible: false })]);
    assertEqual(m.lines().length, 0);
    m.host.remove();
  });

  test('the y range includes the ends of the line', () => {
    const m = mount([S({ y: [3, 4, 5], fitLine: { ...FIT, slope: 10 } })]);
    const e = m.chart._getDataExtent();
    assertEqual(e.yMin, -6);
    assertEqual(e.yMax, 14);
    m.host.remove();
  });

  test('log y: a curve that leaves out values at or below 0', () => {
    const m = mount([S({ y: [1, 5, 6], fitLine: { ...FIT, slope: 4.5 } })], { axisFormat: { yScale: 'log10' } });
    assertEqual(m.chart._axisScaleType('y'), 'log10');
    const pts = m.points(m.lines()[0]);
    assertTrue(pts.length > 10, 'sampled');
    assertTrue(pts.flat().every(Number.isFinite), 'finite');
    assertTrue(pts[0][0] > m.chart._xScale(1), 'starts right of the smallest x');
    m.host.remove();
  });
});
