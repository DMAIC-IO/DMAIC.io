/**
 * Log10 y axis of the charts made of several strips: multi-vari chart and gage
 * run chart. Scale and range come from the module, for all strips alike.
 */
import { suite, test, assertEqual, assertDeepEqual, assertAlmostEqual, assertTrue } from '../../test-utils.js';
import MultiVari from '../../../js/core/chart/types/multi-vari.js';
import GageRunChart from '../../../js/core/chart/types/gage-run-chart.js';

const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const common = { sharedYMin: 0.5, sharedYMax: 2000, showTitle: false, showLegend: false, logY: true };

/** One panel; each list of values is one level on the x axis. */
const multiVari = (lists, extra = {}) => ({
  panels: [{ panelLevel: 'P', groups: lists.map((values, i) => ({ level: `L${i}`, mean: mean(values), series: [{ level: '1', values, mean: mean(values) }] })) }],
  seriesLevels: ['1'], rowLabel: 'R', refValue: 10, ...common, ...extra,
});
/** One part; each list of values belongs to one appraiser. */
const gageRun = (lists, extra = {}) => ({
  panels: [{ part: '1', series: lists.map((values, i) => ({ operator: `O${i}`, values, mean: mean(values) })) }],
  operators: lists.map((_, i) => `O${i}`), refValue: 10, connectWithin: true, showOperatorMean: true, ...common, ...extra,
});

function mount(Type, cfg) {
  const host = document.createElement('div');
  host.style.width = '900px';
  host.style.height = '320px';
  document.body.appendChild(host);
  const chart = new Type(host, cfg, { language: 'de' });
  chart.render();
  const svg = host.querySelector('svg');
  return {
    chart, svg,
    ticks: () => [...svg.querySelectorAll('text.tick-label[text-anchor="end"]')].map((e) => e.textContent),
    clean: () => assertTrue(!/NaN|Infinity/.test(svg.outerHTML), 'no NaN in the drawing'),
    done: () => { chart.destroy(); host.remove(); },
  };
}

for (const [name, Type, config] of [['multi-vari', MultiVari, multiVari], ['gage run chart', GageRunChart, gageRun]]) {
  suite(`log axis: strips of the ${name}`, () => {
    test('two strips with different values have the same scale and ticks', () => {
      const a = mount(Type, config([[0.5, 2], [3, 4]]));
      const b = mount(Type, config([[100, 2000], [300, 400]]));
      assertEqual(a.chart._axisScaleType('y'), 'log10');
      assertDeepEqual(a.ticks(), b.ticks());
      assertAlmostEqual(a.chart._yScale(10), b.chart._yScale(10), 1e-9);
      // Equal ratios are equally long.
      const y = (v) => a.chart._yScale(v);
      assertAlmostEqual(y(1) - y(10), y(10) - y(100), 1e-6);
      a.done();
      b.done();
    });

    test('values and means ≤ 0 are not drawn and not found', () => {
      const m = mount(Type, config([[-5, 0], [20, 40]]));
      m.clean();
      const near = m.chart._findNearby(0.5, 20, 1e9);
      assertTrue(near.every((p) => Number.isFinite(p.py)), 'tooltip has a place');
      m.done();
    });

    test('a reference value ≤ 0 has no line', () => {
      const m = mount(Type, config([[1, 2], [20, 40]], { refValue: -1 }));
      m.clean();
      assertEqual(m.chart._axisScaleType('y'), 'log10');
      m.done();
    });

    test('without the switch, or without a positive range, the axis stays linear', () => {
      for (const extra of [{ logY: false }, { sharedYMin: -5, sharedYMax: -1 }]) {
        const m = mount(Type, config([[-5, -3], [-2, -1]], extra));
        assertEqual(m.chart._axisScaleType('y'), 'linear');
        m.clean();
        m.done();
      }
    });

    test('a scale stored on one strip has no effect', () => {
      const m = mount(Type, config([[1, 2], [3, 4]], { logY: false, axisFormat: { yScale: 'log10' } }));
      assertEqual(m.chart._axisScaleType('y'), 'linear');
      assertDeepEqual(m.chart._logAxes(), { x: false, y: false });
      m.done();
    });
  });
}

suite('log axis: marks of the strips', () => {
  test('multi-vari: points, ticks of the means and an interrupted mean line', () => {
    const m = mount(MultiVari, multiVari([[1, 3], [-9, 1], [10, 30], [20, 40]]));
    assertEqual(m.svg.querySelectorAll('[data-mv-point]').length, 7);
    assertEqual(m.svg.querySelectorAll('[data-mv-group-mean]').length, 3);
    // The second mean is -4: the line runs from the third to the fourth level only.
    const d = m.svg.querySelector('[data-mv-mean-line]').getAttribute('d');
    assertEqual((d.match(/M/g) || []).length, 2);
    assertEqual((d.match(/L/g) || []).length, 1);
    m.done();
  });
});
