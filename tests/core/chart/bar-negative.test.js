/**
 * Bar chart with negative values: the bars hang below the zero line.
 */
import { suite, test, assertEqual, assertTrue, assertAlmostEqual } from '../../test-utils.js';
import BarChart from '../../../js/core/chart/types/bar.js';

function mount(cfg) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new BarChart(host, cfg, { language: 'en' });
  chart.render();
  return { host, chart };
}

const unmount = ({ host, chart }) => { chart.destroy(); host.remove(); };

/** Drawn bar of a category and group. */
const bar = (chart, ci, gi = 0) => chart._barRects.find((r) => r.ci === ci && r.gi === gi);

suite('BarChart — negative values', () => {
  test('a negative bar starts at the zero line and ends at its value', () => {
    const m = mount({ categories: ['a', 'b'], groups: [{ name: 'g', values: [10, -5] }] });
    const r = bar(m.chart, 1);
    assertTrue(!!r, 'bar drawn');
    assertAlmostEqual(r.y, m.chart._yScale(0), 1e-6);
    assertAlmostEqual(r.y + r.h, m.chart._yScale(-5), 1e-6);
    assertTrue(m.chart._yTick.min <= -5, `axis starts at ${m.chart._yTick.min}`);
    assertEqual(m.host.querySelectorAll('.dmike-bar__zero').length, 1);
    unmount(m);
  });

  test('only negative values: all bars are drawn', () => {
    const m = mount({ categories: ['a', 'b'], groups: [{ name: 'g', values: [-10, -5] }] });
    assertTrue(!!bar(m.chart, 0) && !!bar(m.chart, 1), 'bars drawn');
    unmount(m);
  });

  test('stacked: positive segments grow up, negative ones down', () => {
    const groups = [{ name: 'p', values: [4] }, { name: 'n', values: [-3] }, { name: 'q', values: [2] }, { name: 'o', values: [-1] }];
    const m = mount({ stacked: true, categories: ['a'], groups });
    const ends = groups.map((_, gi) => [bar(m.chart, 0, gi).yBot, bar(m.chart, 0, gi).yTop]);
    assertEqual(JSON.stringify(ends), JSON.stringify([[0, 4], [-3, 0], [4, 6], [-4, -3]]));
    assertTrue(m.chart._yTick.min <= -4 && m.chart._yTick.max >= 6, 'axis covers both stacks');
    const [hit] = m.chart._findNearby(0, -3.5, 5);
    assertTrue(hit.node.textContent.includes('o: -1'), hit.node.textContent);
    unmount(m);
  });

  test('the tooltip finds a negative bar', () => {
    const m = mount({ categories: ['a', 'b'], groups: [{ name: 'g', values: [10, -5] }] });
    const [hit] = m.chart._findNearby(1, -2, 5);
    assertTrue(hit.node.textContent.includes('-5'), hit.node.textContent);
    assertEqual(m.chart._findNearby(1, 2, 5).length, 0);
    unmount(m);
  });

  test('without negative values the axis still starts at zero, without a zero line', () => {
    const m = mount({ categories: ['a', 'b'], groups: [{ name: 'g', values: [10, 5] }] });
    assertEqual(m.chart._yTick.min, 0);
    assertEqual(m.host.querySelectorAll('.dmike-bar__zero').length, 0);
    unmount(m);
  });
});
