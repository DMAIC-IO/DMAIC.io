/**
 * D.Mike — chart editor: the "chart" section sits above the title section and
 * holds the fixed plot size (width, height, export only) and the background
 * colour; there are no separate size and background sections any more.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import { edChartSection } from '../../../js/core/chart/chart-editor.js';
import ChartBase from '../../../js/core/chart/chart-base.js';

const t = (k) => k;

class Plain extends ChartBase {
  _getDataExtent() { return { xMin: 0, xMax: 10, yMin: 0, yMax: 10 }; }
}

function mountChart() {
  const host = document.createElement('div');
  host.style.width = '700px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new Plain(host, {}, { language: 'de' });
  chart.render();
  chart._editorOpen = true;
  chart._buildEditor();
  return { host, chart, inner: chart._editorInner };
}

suite('chart editor — chart section', () => {
  test('holds width, height, export-only and the background colour', () => {
    const sec = edChartSection({}, () => {}, () => {}, () => {}, t);
    assertEqual(sec.dataset.edSection, 'chart');
    assertEqual(sec.querySelector('.dmike-chart-ed-section-title').textContent, 'chartSection');
    assertDeepEqual([...sec.querySelectorAll('[data-chart-size]')].map(i => i.dataset.chartSize), ['chartWidth', 'chartHeight']);
    assertTrue(!!sec.querySelector('input[data-key="sizeExportOnly"]'), 'export-only checkbox');
    assertTrue(!!sec.querySelector('.dmike-chart-ed-color-pair .dmike-chart-ed-color-swatch'), 'background swatch');
  });

  test('width and height share one "plot size" row, each input named for screen readers', () => {
    const sec = edChartSection({}, () => {}, () => {}, () => {}, t);
    const w = sec.querySelector('[data-chart-size="chartWidth"]');
    const h = sec.querySelector('[data-chart-size="chartHeight"]');
    const row = w.closest('.dmike-chart-ed-size-row');
    assertTrue(!!row, 'size row');
    assertEqual(h.closest('.dmike-chart-ed-size-row'), row);
    assertEqual(row.querySelector('label').textContent, 'plotSize');
    assertEqual(w.getAttribute('aria-label'), 'chartWidth');
    assertEqual(h.getAttribute('aria-label'), 'chartHeight');
  });

  test('a divider separates the size block from the background colour', () => {
    const sec = edChartSection({}, () => {}, () => {}, () => {}, t);
    const hr = sec.querySelector('hr.dmike-chart-ed-divider');
    assertTrue(!!hr, 'divider present');
    assertTrue(hr.previousElementSibling.querySelector('input[data-key="sizeExportOnly"]') !== null
      || hr.previousElementSibling.matches('.dmike-chart-ed-check'), 'after export-only');
    assertTrue(hr.nextElementSibling.matches('.dmike-chart-ed-color-pair'), 'before background');
  });

  test('a size edit sets the config and calls onChange', () => {
    const cfg = {};
    let calls = 0;
    const sec = edChartSection(cfg, () => { calls++; }, () => {}, () => {}, t);
    const w = sec.querySelector('[data-chart-size="chartWidth"]');
    w.value = '640';
    w.dispatchEvent(new Event('change'));
    assertEqual(cfg.chartWidth, 640);
    assertEqual(calls, 1);
  });

  test('a picked background colour sets bgColor and calls onBgChange', () => {
    const cfg = {};
    const got = [];
    const pick = (_e, _cur, cb) => cb('rgba(1,2,3,1)');
    const sec = edChartSection(cfg, () => {}, (c) => got.push(c), pick, t);
    sec.querySelector('.dmike-chart-ed-color-swatch').click();
    assertEqual(cfg.bgColor, 'rgba(1,2,3,1)');
    assertDeepEqual(got, [{ bgColor: 'rgba(1,2,3,1)' }]);
  });

  test('ChartBase puts the chart section first, before the title, and no size/background section', () => {
    const m = mountChart();
    const titles = [...m.inner.querySelectorAll(':scope > .dmike-chart-ed-section > .dmike-chart-ed-section-title')]
      .map(el => el.textContent);
    assertEqual(m.inner.firstElementChild.dataset.edSection, 'chart');
    assertEqual(titles[0], 'chartSection');
    assertEqual(titles[1], 'title');
    assertTrue(!titles.includes('size') && !titles.includes('bgColor'), titles.join(','));
    m.chart.destroy(); m.host.remove();
  });
});
