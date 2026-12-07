/**
 * D.Mike — ChartBase: static reference line labels (showLabel: true).
 * They must be visible for both directions: not cut off by the plot clip
 * path and inside the plot area, in a readable font size.
 */
import { suite, test, assertTrue } from '../../test-utils.js';
import ChartBase from '../../../js/core/chart/chart-base.js';

class Plain extends ChartBase {
  _getDataExtent() { return { xMin: 0, xMax: 10, yMin: 0, yMax: 10 }; }
  _getLegendItems() { return []; }
}

function mount(refLines) {
  const host = document.createElement('div');
  host.style.width = '700px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new Plain(host, { refLines }, { language: 'de' });
  chart.render();
  return { host, chart };
}

const done = (m) => { m.chart.destroy(); m.host.remove(); };
const labelFor = (m, text) => [...m.host.querySelectorAll('[data-ref-static-label]')].find((el) => el.textContent === text);

suite('ChartBase — static reference line labels', () => {
  for (const [dir, value, text] of [['v', 5, 'x̄ = 5'], ['h', 5, 'ȳ = 5'], ['v', 9.9, 'right edge']]) {
    test(`${dir}-line label "${text}" is drawn unclipped inside the plot area`, () => {
      const m = mount([{ dir, value, label: text, showLabel: true, color: 'blue' }]);
      const el = labelFor(m, text);
      assertTrue(!!el, 'label element exists');
      assertTrue(!el.closest('[clip-path]'), 'label is not inside a clipped group');
      const pa = m.chart._plotArea;
      const svgBox = m.host.querySelector('svg').getBoundingClientRect();
      const b = el.getBoundingClientRect();
      const x0 = b.left - svgBox.left, y0 = b.top - svgBox.top;
      assertTrue(x0 >= pa.x - 0.5 && x0 + b.width <= pa.x + pa.w + 0.5, `label x ${x0}..${x0 + b.width} within ${pa.x}..${pa.x + pa.w}`);
      assertTrue(y0 >= pa.y - 0.5 && y0 + b.height <= pa.y + pa.h + 0.5, `label y ${y0}..${y0 + b.height} within ${pa.y}..${pa.y + pa.h}`);
      assertTrue(parseFloat(el.getAttribute('font-size')) >= 12, 'font size at least 12px');
      done(m);
    });
  }
});
