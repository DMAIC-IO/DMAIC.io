/**
 * Individual value plot: bars of the confidence interval of the mean
 * (`showMeanCI`, interval per group as `meanCI`).
 */
import { suite, test, assertEqual, assertTrue } from '../../test-utils.js';
import IndividualValuePlot from '../../../js/core/chart/types/individual-value-plot.js';
import de from '../../../i18n/de.json' with { type: 'json' };

const i18n = {
  t(key) {
    const val = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), de);
    return typeof val === 'string' ? val : key;
  },
};
const GROUPS = [{ name: 'A', values: [4, 5, 6], meanCI: [2.5, 7.5] }, { name: 'B', values: [5] }];

/** Render one chart with an open editor; the host is removed by the caller. */
function mount(extra = {}) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '300px';
  document.body.appendChild(host);
  const chart = new IndividualValuePlot(host, { groups: GROUPS, ...extra }, { language: 'de', i18n });
  chart.render();
  chart._editorOpen = true;
  chart._buildEditor();
  const n = (sel) => [...host.querySelectorAll(sel)];
  return { host, chart, bars: () => n('.chart-mean-ci'), caps: () => n('.chart-mean-ci-cap'), text: () => chart._editorInner.textContent };
}
const LABEL = de.chart.editor.individualValuePlot.showMeanCI;

suite('individual-value-plot: CI of the mean', () => {
  test('off by default, offered in the editor', () => {
    const m = mount();
    assertEqual(m.bars().length, 0);
    assertTrue(typeof LABEL === 'string' && m.text().includes(LABEL), 'switch');
    m.host.remove();
  });

  test('bar from the lower to the upper limit with caps; no bar without an interval', () => {
    const m = mount({ showMeanCI: true });
    assertEqual(m.bars().length, 1);
    assertEqual(m.caps().length, 2);
    const y = (a) => Number(m.bars()[0].getAttribute(a));
    assertTrue(Math.abs(y('y1') - m.chart._yScale(2.5)) < 0.01, 'lower');
    assertTrue(Math.abs(y('y2') - m.chart._yScale(7.5)) < 0.01, 'upper');
    m.host.remove();
  });

  test('the y range includes the interval only when it is shown', () => {
    const off = mount(), on = mount({ showMeanCI: true });
    assertTrue(off.chart._getDataExtent().yMin > 2.5, 'off');
    assertTrue(on.chart._getDataExtent().yMin < 2.5 && on.chart._getDataExtent().yMax > 7.5, 'on');
    off.host.remove(); on.host.remove();
  });

  test('log axis: an end at or below 0 is clipped and has no cap', () => {
    const m = mount({ showMeanCI: true, axisFormat: { yScale: 'log10' }, groups: [{ name: 'A', values: [1, 2, 9], meanCI: [-6.8, 14.8] }] });
    assertEqual(m.bars().length, 1);
    assertEqual(m.caps().length, 1);
    assertTrue(Number.isFinite(Number(m.bars()[0].getAttribute('y1'))), 'finite');
    m.host.remove();
  });

  test('not offered where no group carries an interval', () => {
    const m = mount({ groups: [{ name: 'A', values: [1, 2, 3] }] });
    assertTrue(!m.text().includes(LABEL), 'switch');
    m.host.remove();
  });
});
