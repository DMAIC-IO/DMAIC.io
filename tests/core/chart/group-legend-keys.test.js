/**
 * D.Mike — Group-shaped chart types (bar, mosaic, boxplot, individual value
 * plot, pareto): a group's stable `key` becomes its legend key `s:<key>`, so
 * legend place and eye follow the group across renames; groups without a key
 * keep today's label key.
 */
import { suite, test, assertDeepEqual } from '../../test-utils.js';
import BarChart from '../../../js/core/chart/types/bar.js';
import MosaicChart from '../../../js/core/chart/types/mosaic.js';
import BoxplotChart from '../../../js/core/chart/types/boxplot.js';
import IndividualValuePlotChart from '../../../js/core/chart/types/individual-value-plot.js';
import DotPlotChart from '../../../js/core/chart/types/dot-plot.js';
import ParetoChart from '../../../js/core/chart/types/pareto.js';

/** @param {any} Type @param {object} cfg */
function mount(Type, cfg) {
  const host = document.createElement('div');
  host.style.width = '700px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new Type(host, { showLegend: true, ...cfg }, { language: 'de' });
  chart.render();
  return { host, chart };
}

/** @param {{ host: HTMLElement, chart: any }} m */
const done = (m) => { m.chart.destroy(); m.host.remove(); };

const CATS = { categories: ['P', 'Q'] };
const TYPES = [
  ['bar', BarChart, (groups) => ({ ...CATS, groups: groups.map((g) => ({ ...g, values: [1, 2] })) })],
  ['mosaic', MosaicChart, (groups) => ({ ...CATS, groups: groups.map((g) => ({ ...g, values: [1, 2] })) })],
  ['boxplot', BoxplotChart, (groups) => ({ groups: groups.map((g) => ({ ...g, values: [1, 2, 3, 4] })) })],
  ['individual-value-plot', IndividualValuePlotChart, (groups) => ({ groups: groups.map((g) => ({ ...g, values: [1, 2, 3] })) })],
  ['dot-plot', DotPlotChart, (groups) => ({ groups: groups.map((g) => ({ ...g, values: [1, 2, 3] })) })],
  ['pareto', ParetoChart, (groups) => ({ ...CATS, groups: groups.map((g) => ({ ...g, values: [3, 1] })) })],
];

for (const [name, Type, config] of TYPES) {
  suite(`${name}: legend keys from group keys`, () => {
    test('a keyed group gets the legend key s:<key>, its label key stays as legacy key', () => {
      const m = mount(Type, config([{ key: 'r1|A', name: 'A' }, { key: 'r1|B', name: 'B' }]));
      const entries = m.chart._legendEntries();
      assertDeepEqual(entries.map((e) => e.key), ['s:r1|A', 's:r1|B']);
      assertDeepEqual(entries.map((e) => e.legacyKeys), [['s:A'], ['s:B']]);
      done(m);
    });

    test('a renamed keyed group keeps its legend place and eye', () => {
      const m = mount(Type, {
        ...config([{ key: 'r1', name: 'A renamed' }, { key: 'r2', name: 'B' }]),
        legendOrder: ['s:r2', 's:r1'], legendHidden: ['s:r1'],
      });
      const entries = m.chart._legendEntries();
      assertDeepEqual(entries.map((e) => e.label), ['B', 'A renamed']);
      assertDeepEqual(entries.map((e) => e.storedKey), ['s:r2', 's:r1']);
      done(m);
    });

    test('groups without a key keep the label key', () => {
      const m = mount(Type, config([{ name: 'A' }, { name: 'B' }]));
      assertDeepEqual(m.chart._legendEntries().map((e) => e.key), ['s:A', 's:B']);
      done(m);
    });
  });
}

suite('individual-value-plot: legend marker stroke', () => {
  test('a stroke edit shows in the legend item, falling back like the points do', () => {
    const m = mount(IndividualValuePlotChart, {
      groups: [
        { key: 'r1', name: 'A', values: [1, 2], color: '#112233', stroke: '#aa0000' },
        { key: 'r2', name: 'B', values: [1, 2], color: '#445566' },
        { key: 'r3', name: 'C', values: [1, 2], color: '#778899' },
      ],
      pointStrokes: [null, null, '#00bb00'],
    });
    const items = m.chart._getLegendItems();
    assertDeepEqual(items.map((i) => i.stroke), ['#aa0000', '#445566', '#00bb00']);
    assertDeepEqual(items.map((i) => i.color), ['#112233', '#445566', '#778899']);
    done(m);
  });
});
