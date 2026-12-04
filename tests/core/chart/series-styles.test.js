/**
 * D.Mike — charts whose series come from the data (gage run chart, multi-vari):
 * colour, symbol, name and visibility set in the editor take effect and are
 * stored under the series name (`seriesStyles`).
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import GageRunChart from '../../../js/core/chart/types/gage-run-chart.js';
import MultiVariChart from '../../../js/core/chart/types/multi-vari.js';
import gageRunWidget from '../../../js/widgets/gage-run-chart/schema.js';
import multiVariWidget from '../../../js/widgets/multi-vari-chart/schema.js';
import { checkValue } from '../../../js/core/model.js';

const TYPES = [
  ['gage run chart', GageRunChart, gageRunWidget, () => ({
    operators: ['A', 'B'],
    panels: [{ part: 'P1', series: [{ operator: 'A', values: [1, 2], mean: 1.5 }, { operator: 'B', values: [3, 4], mean: 3.5 }] }],
  })],
  ['multi-vari', MultiVariChart, multiVariWidget, () => ({
    seriesLevels: ['A', 'B'],
    panels: [{ panelLevel: 'P1', groups: [{ level: 'g', mean: 2.5, series: [{ level: 'A', values: [1, 2], mean: 1.5 }, { level: 'B', values: [3, 4], mean: 3.5 }] }] }],
  })],
];

function mount(Type, cfg) {
  const host = document.createElement('div');
  host.style.width = '900px';
  host.style.height = '320px';
  document.body.appendChild(host);
  const chart = new Type(host, { ...cfg, showLegend: false }, { language: 'de' });
  chart.render();
  return {
    chart,
    series: (i) => chart._getSeriesDescriptors()[i],
    drawn: () => { chart.render(); return host.querySelector('svg').outerHTML; },
    done: () => { chart.destroy(); host.remove(); },
  };
}

for (const [name, Type, widget, config] of TYPES) {
  suite(`Series styles — ${name}`, () => {
    test('a chosen colour is drawn, shown in the legend and stored by name', () => {
      const m = mount(Type, config());
      m.series(1).setColor('rgba(1,2,3,1.00)');
      assertTrue(m.drawn().includes('rgba(1,2,3,1.00)'), 'drawn');
      assertEqual(m.series(1).getColor(), 'rgba(1,2,3,1.00)');
      assertEqual(m.chart._getLegendItems()[1].color, 'rgba(1,2,3,1.00)');
      assertDeepEqual(m.chart.config.seriesStyles, [{ name: 'B', color: 'rgba(1,2,3,1.00)' }]);
      m.done();
    });

    test('a chosen symbol applies to this series only', () => {
      const m = mount(Type, config());
      m.series(0).setSymbol('star');
      assertEqual(m.series(0).getSymbol(), 'star');
      assertDeepEqual(m.chart._getLegendItems().map((it) => it.symbol), ['star', 'square']);
      m.done();
    });

    test('a new name shows in the legend; an empty one restores the name from the data', () => {
      const m = mount(Type, config());
      m.series(0).setName('Alpha');
      assertEqual(m.series(0).getName(), 'Alpha');
      assertEqual(m.chart._getLegendItems()[0].label, 'Alpha');
      m.series(0).setName('');
      assertEqual(m.series(0).getName(), 'A');
      assertEqual(m.chart.config.seriesStyles, undefined);
      m.done();
    });

    test('a hidden series is neither drawn nor in the legend nor hovered', () => {
      const m = mount(Type, config());
      const color = 'rgba(9,8,7,1.00)';
      m.series(1).setColor(color);
      m.series(1).setVisible(false);
      assertEqual(m.series(1).isVisible(), false);
      assertTrue(!m.drawn().includes(color), 'not drawn');
      assertEqual(m.chart._getLegendItems().length, 1);
      assertEqual(m.chart._findNearby(0.5, 4, 1e9).some((hit) => hit.color === color), false);
      m.series(1).setVisible(true);
      assertTrue(m.drawn().includes(color), 'drawn again');
      m.done();
    });

    test('the stored settings accept the series styles', () => {
      const edits = { seriesStyles: [{ name: 'A', label: 'Alpha', color: 'red', symbol: 'star', visible: false }] };
      assertDeepEqual(checkValue(widget.edits(), 'e', edits), edits);
      assertDeepEqual(widget.editable.base, Type.editorKeys);
    });
  });
}
