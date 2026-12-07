/**
 * D.Mike — scatter chart: `shapes` layer (rect, segment, labels) and
 * per-point marker colours (`series[].colors`).
 */
import { suite, test, assertTrue, assertEqual } from '../test-utils.js';
import ScatterChart from '../../js/core/chart/types/scatter.js';

/**
 * Render a scatter chart, run the check against its SVG, clean up.
 * @param {object} config
 * @param {function(SVGElement): void} check
 */
function withChart(config, check) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new ScatterChart(host, config, { language: 'de' });
  chart.render();
  try {
    check(chart._svg);
  } finally {
    chart.destroy();
    host.remove();
  }
}

const base = { xMin: 0, xMax: 10, yMin: 0, yMax: 10, series: [{ name: 'P', x: [1], y: [1] }] };

suite('scatter-chart: shapes and point colours', () => {
  test('rect shape draws one .chart-shape[data-shape-kind=rect] with the resolved fill', () => {
    const shapes = [{ kind: 'rect', x0: 2, x1: 4, y0: 2, y1: 6, fill: 'rgba(0,128,0,0.3)', key: 'r1' }];
    withChart({ ...base, shapes }, (svg) => {
      const rects = svg.querySelectorAll('.chart-shape[data-shape-kind="rect"]');
      assertEqual(rects.length, 1);
      assertEqual(rects[0].getAttribute('data-shape-key'), 'r1');
      assertTrue(Number(rects[0].getAttribute('width')) > 0);
      assertTrue(Number(rects[0].getAttribute('height')) > 0);
      assertEqual(rects[0].getAttribute('fill'), 'rgba(0,128,0,0.3)');
    });
  });

  test('segment with arrow end draws a line and an arrow head', () => {
    const shapes = [{ kind: 'segment', x0: 1, y0: 1, x1: 8, y1: 5, arrow: 'end', key: 's1' }];
    withChart({ ...base, shapes }, (svg) => {
      const seg = svg.querySelectorAll('[data-shape-kind="segment"]');
      assertEqual(seg.length, 1);
      assertEqual(seg[0].getAttribute('data-shape-key'), 's1');
      assertEqual(seg[0].querySelectorAll('line').length, 1);
      assertEqual(seg[0].querySelectorAll('polygon').length, 1);
    });
  });

  test('segment without arrow draws no arrow head', () => {
    const shapes = [{ kind: 'segment', x0: 1, y0: 1, x1: 8, y1: 5 }];
    withChart({ ...base, shapes }, (svg) => {
      assertEqual(svg.querySelectorAll('[data-shape-kind="segment"] polygon').length, 0);
    });
  });

  test('shape label renders text', () => {
    const shapes = [{ kind: 'rect', x0: 2, x1: 4, y0: 2, y1: 6, label: 'Rechteck = Produkt' }];
    withChart({ ...base, shapes }, (svg) => {
      const labels = svg.querySelectorAll('.chart-shape-label');
      assertEqual(labels.length, 1);
      assertEqual(labels[0].textContent, 'Rechteck = Produkt');
    });
  });

  test('shapes do not extend the axis range', () => {
    const series = [{ name: 'P', x: [0, 5, 10], y: [0, 5, 10] }];
    /** @param {object} svg @returns {string[]} x tick labels */
    const ticks = (svg) => [...svg.querySelectorAll('text.tick-label')].map((el) => el.textContent);
    let without = [];
    withChart({ series }, (svg) => { without = ticks(svg); });
    assertTrue(without.length > 0);
    withChart({ series, shapes: [{ kind: 'rect', x0: 2, x1: 50, y0: 2, y1: 60 }] }, (svg) => {
      assertEqual(ticks(svg).join('|'), without.join('|'));
    });
  });

  test('no shapes: no .chart-shape', () => {
    withChart(base, (svg) => assertEqual(svg.querySelectorAll('.chart-shape').length, 0));
  });

  test('marker without colors uses series colour', () => {
    const config = { ...base, series: [{ name: 'P', x: [1, 2], y: [1, 2], color: 'red' }] };
    withChart(config, (svg) => {
      const m = svg.querySelectorAll('circle[data-series="0"]');
      assertEqual(m.length, 2);
      m.forEach((c) => assertEqual(c.getAttribute('fill'), 'red'));
    });
  });

  test('colors overrides the fill per point', () => {
    const config = { ...base, series: [{ name: 'P', x: [1, 2, 3], y: [1, 2, 3], color: 'green', colors: ['red', '', 'blue'] }] };
    withChart(config, (svg) => {
      const m = [...svg.querySelectorAll('circle[data-series="0"]')];
      assertEqual(m.length, 3);
      assertEqual(m[0].getAttribute('data-index'), '0');
      assertEqual(m[0].getAttribute('fill'), 'red');
      assertEqual(m[1].getAttribute('fill'), 'green');
      assertEqual(m[2].getAttribute('fill'), 'blue');
    });
  });
});
