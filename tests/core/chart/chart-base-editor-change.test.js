/**
 * D.Mike — ChartBase: config.onEditorChange fires after each editor edit.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import ChartBase from '../../../js/core/chart/chart-base.js';

class TwoSeries extends ChartBase {
  _getDataExtent() { return { xMin: 0, xMax: 1, yMin: 0, yMax: 1 }; }
  _getLegendItems() { return [{ type: 'rect', color: 'red', label: 'A' }]; }
  _getSeriesDescriptors() {
    const s = this.config.s;
    return [{
      index: 0, getName: () => s.name, setName: (v) => { s.name = v; },
      getColor: () => 'red', setColor: () => {},
      isVisible: () => s.visible, setVisible: (v) => { s.visible = v; },
    }];
  }
  _buildTypeEditor(inner, _t, _onUpdate, onChange) {
    const b = document.createElement('button');
    b.dataset.test = 'type-change';
    b.addEventListener('click', () => { this.config.flag = true; onChange(); });
    inner.appendChild(b);
  }
}

function mount(cfg) {
  const host = document.createElement('div');
  host.style.width = '700px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new TwoSeries(host, cfg, { language: 'de' });
  chart.render();
  chart._editorOpen = true;
  chart._buildEditor();
  return { host, chart, inner: chart._editorInner };
}

suite('ChartBase — onEditorChange', () => {
  test('fires after a checkbox edit, with the chart as argument', () => {
    let calls = 0; let arg = null;
    const m = mount({ s: { name: 'A', visible: true }, onEditorChange: (c) => { calls++; arg = c; } });
    const box = m.inner.querySelector('input[type="checkbox"]');
    box.checked = !box.checked;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    assertTrue(calls >= 1, 'callback ran');
    assertEqual(arg, m.chart);
    m.chart.destroy(); m.host.remove();
  });
  test('fires after a series visibility toggle (onUpdate path)', () => {
    let calls = 0;
    const m = mount({ s: { name: 'A', visible: true }, onEditorChange: () => { calls++; } });
    m.inner.querySelector('.dmike-chart-ed-series-header button').click();
    assertEqual(m.chart.config.s.visible, false);
    assertTrue(calls >= 1);
    m.chart.destroy(); m.host.remove();
  });
  test('fires after a series rename', () => {
    let calls = 0;
    const m = mount({ s: { name: 'A', visible: true }, onEditorChange: () => { calls++; } });
    const inp = m.inner.querySelector('.dmike-chart-ed-series-header input');
    inp.value = 'B';
    inp.dispatchEvent(new Event('change'));
    assertEqual(m.chart.config.s.name, 'B');
    assertEqual(calls, 1);
    m.chart.destroy(); m.host.remove();
  });
  test('type editor onChange notifies without rebuilding the editor', () => {
    let calls = 0;
    const m = mount({ s: { name: 'A', visible: true }, onEditorChange: () => { calls++; } });
    const btn = m.inner.querySelector('[data-test="type-change"]');
    btn.click();
    assertEqual(calls, 1);
    assertTrue(btn.isConnected, 'editor not rebuilt');
    m.chart.destroy(); m.host.remove();
  });
  test('no callback → edits still work, nothing throws', () => {
    const m = mount({ s: { name: 'A', visible: true } });
    m.inner.querySelector('[data-test="type-change"]').click();
    assertEqual(m.chart.config.flag, true);
    m.chart.destroy(); m.host.remove();
  });
  test('refreshEditor: after update() with new objects an edit reaches the new config', () => {
    let calls = 0;
    const m = mount({ s: { name: 'A', visible: true }, onEditorChange: () => { calls++; } });
    const fresh = { name: 'A', visible: true };
    m.chart.update({ s: fresh });
    m.chart.refreshEditor();
    const inp = m.inner.querySelector('.dmike-chart-ed-series-header input');
    inp.value = 'Z';
    inp.dispatchEvent(new Event('change'));
    assertEqual(fresh.name, 'Z');
    assertEqual(m.chart.config.s.name, 'Z');
    assertTrue(calls >= 1);
    m.chart.destroy(); m.host.remove();
  });
  test('refreshEditor: does nothing while the editor is closed', () => {
    const m = mount({ s: { name: 'A', visible: true } });
    m.chart._editorOpen = false;
    const before = m.inner.firstChild;
    m.chart.refreshEditor();
    assertEqual(m.inner.firstChild, before);
    m.chart.destroy(); m.host.remove();
  });
});

/** The range input of the slider row whose label reads `label`. */
function slider(inner, label) {
  const row = [...inner.querySelectorAll('.dmike-slider-row')]
    .find((r) => r.querySelector('.dmike-slider-row__label')?.textContent === label);
  return row.querySelector('input[type="range"]');
}

suite('ChartBase — editor changes reach config.onEditorChange', () => {
  test('a title font size edit in the swatch picker reports via config.onEditorChange', () => {
    const m = mount({ s: { name: 'A', visible: true } });
    let calls = 0;
    m.chart.config.onEditorChange = (c) => { calls++; assertEqual(c, m.chart); };
    m.inner.querySelector('[data-key="titleStyle"]').click();
    const inp = document.querySelector('.dmike-chart-ed-cp-popup [data-cp-slider] input[type="range"]');
    inp.value = '22';
    inp.dispatchEvent(new Event('input'));
    document.querySelector('.dmike-chart-ed-cp-overlay')?.click();
    assertEqual(m.chart.config.titleSize, 22);
    assertTrue(calls >= 1, 'reported');
    m.chart.destroy(); m.host.remove();
  });
  test('a background colour edit reports via config.onEditorChange', () => {
    const m = mount({ s: { name: 'A', visible: true } });
    let calls = 0;
    m.chart.config.onEditorChange = () => { calls++; };
    const pairs = [...m.inner.querySelectorAll('.dmike-chart-ed-color-pair')]
      .filter((r) => r.querySelector('label')?.textContent === 'bgColorLabel');
    pairs[0].querySelector('.dmike-chart-ed-color-swatch').click();
    const hex = document.querySelector('.dmike-chart-ed-cp-hex-input');
    hex.value = '#112233';
    hex.dispatchEvent(new Event('input'));
    document.querySelector('.dmike-chart-ed-cp-overlay')?.click();
    assertTrue(String(m.chart.config.bgColor).includes('17'), 'bgColor set');
    assertTrue(calls >= 1, 'reported');
    m.chart.destroy(); m.host.remove();
  });
  test('editorKeys of the base class hold the base list', () => {
    assertDeepEqual(ChartBase.editorKeys, [
      'title', 'showTitle', 'xLabel', 'yLabel', 'showXLabel', 'showYLabel',
      'showLegend', 'titleSize', 'titleColor', 'labelSize', 'xLabelSize', 'yLabelSize',
      'xLabelColor', 'yLabelColor', 'tickSize', 'tickColor', 'legendSize', 'showXTicks', 'showYTicks',
      'showXGrid', 'showYGrid', 'bgColor', 'plotFill', 'frameStyle', 'frameColor', 'frameWidth', 'refLines', 'refAreas', 'axisRange',
      'axisFormat', 'chartWidth', 'chartHeight', 'sizeExportOnly', 'legendOrder', 'legendHidden',
    ]);
  });
  test('legend text uses config.legendSize', () => {
    const m = mount({ s: { name: 'A', visible: true }, legendSize: 17 });
    const txt = m.host.querySelector('[data-legend-item]');
    assertEqual(txt.getAttribute('font-size'), '17px');
    m.chart.destroy(); m.host.remove();
  });
  test('all font size sliders share one scale', () => {
    const m = mount({ s: { name: 'A', visible: true } });
    const ranges = ['legendFontSize']
      .map((l) => { const i = slider(m.inner, l); return `${i.min}-${i.max}`; });
    for (const key of ['titleStyle', 'xLabelStyle', 'tickStyle']) {
      m.inner.querySelector(`[data-key="${key}"]`).click();
      const i = document.querySelector('.dmike-chart-ed-cp-popup [data-cp-slider] input[type="range"]');
      ranges.push(`${i.min}-${i.max}`);
      document.querySelector('.dmike-chart-ed-cp-overlay')?.click();
    }
    assertDeepEqual(ranges, ['6-30', '6-30', '6-30', '6-30']);
    m.chart.destroy(); m.host.remove();
  });
  test('the legend section offers a font size slider that sets legendSize', () => {
    const m = mount({ s: { name: 'A', visible: true } });
    const legendSec = m.inner.querySelector('[data-ed-section="legend"]');
    const row = [...legendSec.querySelectorAll('.dmike-slider-row')]
      .find(r => r.querySelector('label')?.textContent === 'legendFontSize');
    assertTrue(!!row, 'legend slider row present');
    const slider = row.querySelector('input[type="range"]');
    slider.value = '15';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    assertEqual(m.chart.config.legendSize, 15);
    assertEqual(m.host.querySelector('[data-legend-item]').getAttribute('font-size'), '15px');
    m.chart.destroy(); m.host.remove();
  });
});

suite('ChartBase — series editor colour', () => {
  test('the series colour is edited only via the swatch in front of the name', () => {
    const m = mount({ s: { name: 'A', visible: true } });
    const item = m.inner.querySelector('.dmike-chart-ed-series-item');
    assertTrue(!!item.querySelector('.dmike-chart-ed-series-header .dmike-chart-ed-color-swatch'), 'header swatch');
    assertEqual(item.querySelector('.dmike-chart-ed-series-details .dmike-chart-ed-color-pair'), null);
    m.chart.destroy(); m.host.remove();
  });

  test('the swatch opens a style picker; rebuild and destroy close it', () => {
    const m = mount({ s: { name: 'A', visible: true } });
    const popups = () => document.querySelectorAll('.dmike-chart-ed-cp-popup').length;
    m.inner.querySelector('.dmike-chart-ed-series-header .dmike-chart-ed-color-swatch')
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    assertEqual(popups(), 1);
    m.chart._buildEditor();
    assertEqual(popups(), 0);
    m.inner.querySelector('.dmike-chart-ed-series-header .dmike-chart-ed-color-swatch')
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    m.chart.destroy();
    assertEqual(popups(), 0);
    m.host.remove();
  });
});

/** One series whose legend entry is its name. */
class NamedSeries extends TwoSeries {
  _getLegendItems() { return [{ type: 'rect', color: 'red', label: this.config.s.name }]; }
}

suite('ChartBase — series rename updates the legend order list', () => {
  test('the order list shows the new name at once, the name field stays', () => {
    const host = document.createElement('div');
    host.style.width = '700px';
    host.style.height = '400px';
    document.body.appendChild(host);
    const chart = new NamedSeries(host, { s: { name: 'A', visible: true } }, { language: 'de' });
    try {
      chart.render();
      chart._editorOpen = true;
      chart._buildEditor();
      const inner = chart._editorInner;
      const labels = () => [...inner.querySelectorAll('[data-ed-section="legendOrder"] .dmike-chart-ed-legend-label')]
        .map((el) => el.textContent);
      assertDeepEqual(labels(), ['A']);
      const inp = inner.querySelector('.dmike-chart-ed-series-header input');
      inp.value = 'Renamed';
      inp.dispatchEvent(new Event('change'));
      assertDeepEqual(labels(), ['Renamed']);
      assertTrue(inp.isConnected, 'editor rows kept (Tab moves on)');
    } finally {
      chart.destroy(); host.remove();
    }
  });
});
