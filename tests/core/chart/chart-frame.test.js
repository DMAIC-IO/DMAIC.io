/**
 * Chart frame: a line around the whole chart (title and legend included),
 * set in the chart editor with `frameStyle`, `frameColor` and `frameWidth`.
 * No frame unless a style is chosen.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import ScatterChart from '../../../js/core/chart/types/scatter.js';
import PieChart from '../../../js/core/chart/types/pie.js';
import { edChartSection } from '../../../js/core/chart/chart-editor.js';

const t = (k) => k;
const FRAME = '[data-part="chart-frame"]';

function mount(Type, cfg) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new Type(host, cfg, { language: 'de' });
  chart.render();
  return { chart, frame: () => chart._svg.querySelector(FRAME), done() { chart.destroy(); host.remove(); } };
}

/** Frame row of a chart section, with the picker call captured. */
function frameRow(cfg) {
  const seen = { changes: 0 };
  const pick = (_e, color, cb, opts) => Object.assign(seen, { color, cb, opts });
  const sec = edChartSection(cfg, () => { seen.changes++; }, () => {}, pick, t);
  seen.swatch = sec.querySelector('[data-key="chartFrame"]');
  seen.swatch.click();
  seen.select = seen.opts.content[0].querySelector('select');
  return seen;
}

suite('chart frame', () => {
  test('no frame by default and with style "none"', () => {
    for (const cfg of [{}, { frameStyle: 'none', frameColor: 'rgba(1,2,3,1)', frameWidth: 4 }]) {
      const m = mount(ScatterChart, cfg);
      assertEqual(m.frame(), null);
      m.done();
    }
  });

  test('the frame lies completely inside the chart, for axis and pie charts', () => {
    for (const Type of [ScatterChart, PieChart]) {
      const m = mount(Type, { frameStyle: 'solid', frameColor: 'rgba(1,2,3,1)', frameWidth: 4 });
      // The drawn size: without chart.css the host grows with the svg, so a new measurement differs.
      const { width: w, height: h } = m.chart._svg.viewBox.baseVal;
      const f = m.frame();
      assertTrue(!!f, Type.name);
      assertDeepEqual(['x', 'y', 'width', 'height'].map((a) => Number(f.getAttribute(a))), [2, 2, w - 4, h - 4]);
      assertEqual(f.getAttribute('stroke'), 'rgba(1,2,3,1)');
      assertEqual(f.getAttribute('stroke-width'), '4');
      assertEqual(f.getAttribute('pointer-events'), 'none');
      assertEqual(f.getAttribute('stroke-dasharray'), null);
      m.done();
    }
  });

  test('a dashed frame without colour and width: theme colour, 1 px', () => {
    const m = mount(ScatterChart, { frameStyle: 'dash' });
    assertEqual(m.frame().getAttribute('stroke-width'), '1');
    assertEqual(m.frame().getAttribute('stroke-dasharray'), '4,2.5');
    assertTrue(!!m.frame().getAttribute('stroke'));
    m.done();
  });

  test('the exported SVG contains the frame', () => {
    const m = mount(ScatterChart, { frameStyle: 'solid' });
    assertTrue(m.chart.toSVGString().includes('data-part="chart-frame"'));
    m.done();
  });

  test('both chart kinds store the three settings', () => {
    for (const Type of [ScatterChart, PieChart]) {
      for (const k of ['frameStyle', 'frameColor', 'frameWidth']) assertTrue(Type.editorKeys.includes(k), `${Type.name} ${k}`);
    }
  });

  test('editor: the swatch is a named button, the picker holds style and width', () => {
    const cfg = {};
    const r = frameRow(cfg);
    assertEqual(r.swatch.tagName, 'BUTTON');
    assertEqual(r.swatch.getAttribute('aria-label'), 'chartFrame');
    assertDeepEqual([...r.select.options].map((o) => o.value), ['none', 'solid', 'dash', 'dot', 'longdash']);
    assertEqual(r.select.value, 'none');
    const { min, max, step, value } = r.opts.slider;
    assertDeepEqual([min, max, step, value], [0.5, 10, 0.5, 1]);
    r.select.value = 'dot';
    r.select.dispatchEvent(new Event('change'));
    assertDeepEqual(cfg, { frameStyle: 'dot' });
    assertEqual(r.changes, 1);
  });

  test('editor: a colour or width without a frame turns on a solid one', () => {
    const byColor = {};
    const a = frameRow(byColor);
    a.cb('rgba(1,2,3,1)');
    assertEqual(byColor.frameColor, 'rgba(1,2,3,1)');
    assertEqual(byColor.frameStyle, 'solid');
    assertEqual(a.select.value, 'solid');

    const byWidth = { frameStyle: 'none' };
    frameRow(byWidth).opts.slider.onInput(3);
    assertEqual(byWidth.frameWidth, 3);
    assertEqual(byWidth.frameStyle, 'solid');

    const kept = { frameStyle: 'dash' };
    frameRow(kept).cb('rgba(1,2,3,1)');
    assertEqual(kept.frameStyle, 'dash');
  });

  test('editor: "Automatic" drops colour and width, the style stays', () => {
    const cfg = { frameStyle: 'dash', frameColor: 'rgba(1,2,3,1)', frameWidth: 3 };
    frameRow(cfg).opts.auto.onClick();
    assertDeepEqual(cfg, { frameStyle: 'dash' });
  });
});
