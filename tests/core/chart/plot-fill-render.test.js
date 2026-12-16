/**
 * Plot area fill: the rect drawn under all plot layers, solid or gradient.
 */
import { suite, test, assertEqual, assertTrue } from '../../test-utils.js';
import ScatterChart from '../../../js/core/chart/types/scatter.js';
import PieChart from '../../../js/core/chart/types/pie.js';

const FILL = '[data-part="plot-fill"]';

function mount(Type, cfg) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new Type(host, cfg, { language: 'de' });
  chart.render();
  return { chart, rect: () => chart._svg.querySelector(FILL), done() { chart.destroy(); host.remove(); } };
}

const solid = { mode: 'solid', color: 'rgba(10,20,30,1)' };
const area90 = {
  mode: 'gradient', anchor: 'area', angle: 90,
  stops: [{ pos: 0, color: 'rgba(255,0,0,1)' }, { pos: 0.5, color: 'rgba(0,255,0,1)' }, { pos: 1, color: 'rgba(0,0,255,1)' }],
};
const gradientOf = (m) => m.chart._svg.querySelector(`#plot-fill-${m.chart._uid}`);

suite('plot area fill rendering', () => {
  test('no fill without plotFill and with null', () => {
    for (const cfg of [{}, { plotFill: null }]) {
      const m = mount(ScatterChart, cfg);
      assertEqual(m.rect(), null);
      m.done();
    }
  });

  test('solid fill covers the plot area and comes first', () => {
    const m = mount(ScatterChart, { plotFill: solid });
    const pa = m.chart._plotArea;
    const r = m.rect();
    assertEqual(Number(r.getAttribute('x')), pa.x);
    assertEqual(Number(r.getAttribute('y')), pa.y);
    assertEqual(Number(r.getAttribute('width')), pa.w);
    assertEqual(Number(r.getAttribute('height')), pa.h);
    assertEqual(r.getAttribute('fill'), 'rgba(10,20,30,1)');
    assertEqual(r.getAttribute('pointer-events'), 'none');
    const groups = [...m.chart._svg.children].filter((c) => c.tagName === 'g');
    assertTrue(groups[0].contains(r), 'first group');
    assertTrue(!!groups[0].getAttribute('clip-path'));
    m.done();
  });

  test('area gradient at 90 degrees runs from the top to the bottom of the plot area', () => {
    const m = mount(ScatterChart, { plotFill: area90 });
    const pa = m.chart._plotArea;
    const g = gradientOf(m);
    assertEqual(m.rect().getAttribute('fill'), `url(#plot-fill-${m.chart._uid})`);
    assertEqual(g.getAttribute('gradientUnits'), 'userSpaceOnUse');
    assertEqual(g.getAttribute('spreadMethod'), 'pad');
    assertTrue(Math.abs(Number(g.getAttribute('x1')) - Number(g.getAttribute('x2'))) < 1e-6);
    assertTrue(Math.abs(Number(g.getAttribute('y1')) - pa.y) < 1e-6);
    assertTrue(Math.abs(Number(g.getAttribute('y2')) - (pa.y + pa.h)) < 1e-6);
    assertEqual(g.querySelectorAll('stop').length, 3);
    m.done();
  });

  test('a y anchored gradient moves with the axis', () => {
    const fill = { mode: 'gradient', anchor: 'y', stops: [{ pos: 0, color: 'rgba(255,0,0,1)' }, { pos: 10, color: 'rgba(0,0,255,1)' }] };
    const m = mount(ScatterChart, { plotFill: fill, data: [{ x: 1, y: 1 }, { x: 2, y: 20 }], axisRange: { yMax: 40 } });
    const before = Number(gradientOf(m).getAttribute('y1'));
    m.chart.config.axisRange = { yMax: 100 };
    m.chart.render();
    const after = Number(gradientOf(m).getAttribute('y1'));
    assertTrue(before !== after, `${before} vs ${after}`);
    m.done();
  });

  test('gradient ids are unique per chart', () => {
    const a = mount(ScatterChart, { plotFill: area90 });
    const b = mount(ScatterChart, { plotFill: area90 });
    assertTrue(gradientOf(a).id !== gradientOf(b).id);
    a.done();
    b.done();
  });

  test('the SVG export contains the gradient', () => {
    const m = mount(ScatterChart, { plotFill: area90 });
    assertTrue(m.chart.toSVGString().includes('<linearGradient'));
    m.done();
  });

  test('a pie chart draws no plot fill', () => {
    const m = mount(PieChart, { plotFill: solid });
    assertEqual(m.rect(), null);
    m.done();
  });
});
