/**
 * D.Mike — chart editor number fields: text inputs that read and show numbers
 * in the app language. Invalid input is marked and changes nothing, it never
 * becomes 0.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import { edInlineNum, edChartSection, edRefLinesSection } from '../../../js/core/chart/chart-editor.js';
import ChartBase from '../../../js/core/chart/chart-base.js';

const t = (k) => k;
const INVALID = 'dmike-chart-ed-input--invalid';

class Plain extends ChartBase {
  _getDataExtent() { return { xMin: 0, xMax: 10, yMin: 0, yMax: 10 }; }
}

function type(inp, text) {
  inp.value = text;
  inp.dispatchEvent(new Event('change', { bubbles: true }));
}

function numField(value, lang = 'de') {
  const got = [];
  const row = edInlineNum('n', value, (v) => got.push(v), { lang, hint: 'bad' });
  return { inp: row.querySelector('input'), got };
}

suite('chart editor — number fields', () => {
  test('edInlineNum shows the value in the app language', () => {
    assertEqual(numField(1234.5, 'de').inp.value, '1234,5');
    assertEqual(numField(1234.5, 'en').inp.value, '1234.5');
    assertEqual(numField(1, 'de').inp.type, 'text');
    assertEqual(numField(1, 'de').inp.inputMode, 'decimal');
  });

  test('edInlineNum reads a decimal comma and a decimal point in either language', () => {
    for (const lang of ['de', 'en']) {
      const { inp, got } = numField(0, lang);
      type(inp, '2,5');
      type(inp, '3.5');
      assertDeepEqual(got, [2.5, 3.5]);
      assertEqual(inp.value, lang === 'de' ? '3,5' : '3.5');
    }
  });

  test('edInlineNum: invalid or empty input is marked and never reported', () => {
    const { inp, got } = numField(7);
    for (const bad of ['abc', '', '1,2,3', 'Infinity']) {
      type(inp, bad);
      assertDeepEqual(got, [], bad);
      assertTrue(inp.classList.contains(INVALID), bad);
      assertEqual(inp.getAttribute('aria-invalid'), 'true');
      assertEqual(inp.title, 'bad');
    }
    type(inp, '8');
    assertDeepEqual(got, [8]);
    assertTrue(!inp.classList.contains(INVALID));
    assertTrue(!inp.hasAttribute('aria-invalid'));
    assertEqual(inp.title, '');
  });

  test('a reference line keeps its value after invalid input', () => {
    const line = { dir: 'v', value: 4, label: '', color: 'red', dash: 'dash' };
    const sec = edRefLinesSection([line], { onUpdate: () => {}, onOpenColorPicker: () => {} }, t, 'de');
    const inp = sec.querySelector('input.dmike-chart-ed-num');
    type(inp, 'x');
    assertEqual(line.value, 4);
    type(inp, '4,25');
    assertEqual(line.value, 4.25);
  });

  test('plot size: invalid text keeps the stored side, empty means automatic', () => {
    const cfg = { chartWidth: 640 };
    let calls = 0;
    const sec = edChartSection(cfg, () => { calls++; }, () => {}, () => {}, t, 'de');
    const w = sec.querySelector('[data-chart-size="chartWidth"]');
    type(w, 'abc');
    assertEqual(cfg.chartWidth, 640);
    assertEqual(calls, 0);
    assertTrue(w.classList.contains(INVALID));
    type(w, '700,4');
    assertEqual(cfg.chartWidth, 700);
    assertEqual(w.value, '700');
    type(w, '');
    assertEqual(cfg.chartWidth, null);
    assertTrue(!w.classList.contains(INVALID));
  });

  test('axis range: comma is read, invalid text keeps the stored limit and its mark', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const chart = new Plain(host, { axisRange: { xMin: 1.5 } }, { language: 'de' });
    chart._editorOpen = true;
    chart._buildEditor();
    const field = (k) => chart._editorInner.querySelector(`[data-axis-range="${k}"]`);
    assertEqual(field('xMin').value, '1,5');
    type(field('xMin'), 'x1');
    assertDeepEqual(chart.config.axisRange, { xMin: 1.5 });
    assertTrue(field('xMin').classList.contains(INVALID));
    type(field('xMax'), '7,5');
    assertDeepEqual(chart.config.axisRange, { xMin: 1.5, xMax: 7.5 });
    assertTrue(field('xMin').classList.contains(INVALID), 'still unreadable');
    assertTrue(!field('xMax').classList.contains(INVALID));
    type(field('xMin'), '');
    assertDeepEqual(chart.config.axisRange, { xMax: 7.5 });
    assertTrue(!field('xMin').classList.contains(INVALID));
    chart.destroy(); host.remove();
  });
});
