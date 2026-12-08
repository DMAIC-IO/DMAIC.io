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

/**
 * Mount a scatter chart with real layout, run the async check, clean up.
 * @param {object} config
 * @param {function(ScatterChart, HTMLElement): (void|Promise<void>)} check
 * @returns {Promise<void>}
 */
async function withLiveChart(config, check) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new ScatterChart(host, config, { language: 'de' });
  chart.render();
  try {
    await check(chart, host);
  } finally {
    chart.destroy();
    host.remove();
  }
}

/** @param {Element} el @returns {{x: number, y: number}} client centre of an element */
function centre(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** @param {EventTarget} target @param {string} type @param {{x: number, y: number}} p */
function fire(target, type, p) {
  target.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, button: 0, clientX: p.x, clientY: p.y,
  }));
}

/** @param {ScatterChart} chart @returns {Element} the first marker */
function firstMarker(chart) {
  return chart._svg.querySelector('[data-series="0"][data-index="0"]');
}

const roleBase = {
  xMin: 0, xMax: 10, yMin: 0, yMax: 10, xExact: true, yExact: true,
  series: [{ name: 'P', x: [5], y: [5] }],
};

suite('scatter-chart: point roles', () => {
  test('click on a marker reports selectPoint', async () => {
    const calls = [];
    const config = {
      ...roleBase, series: [{ name: 'P', x: [2, 8], y: [2, 8] }],
      commandRoles: ['selectPoint'], onCommand: (role, payload) => calls.push({ role, payload }),
    };
    await withLiveChart(config, (chart) => {
      const m = chart._svg.querySelector('[data-series="0"][data-index="1"]');
      const p = centre(m);
      fire(m, 'pointerdown', p);
      fire(window, 'pointerup', p);
      assertEqual(calls.length, 1);
      assertEqual(calls[0].role, 'selectPoint');
      assertEqual(calls[0].payload.series, 0);
      assertEqual(calls[0].payload.index, 1);
    });
  });

  test('drag reports movePoint with data coordinates', async () => {
    const calls = [];
    const config = {
      ...roleBase, commandRoles: ['selectPoint', 'movePoint'],
      onCommand: (role, payload) => { calls.push({ role, payload }); },
    };
    await withLiveChart(config, (chart) => {
      const m = firstMarker(chart);
      const p = centre(m);
      const q = { x: p.x + 40, y: p.y };
      fire(m, 'pointerdown', p);
      fire(window, 'pointermove', q);
      fire(window, 'pointerup', q);
      assertEqual(calls.length, 1);
      assertEqual(calls[0].role, 'movePoint');
      assertEqual(calls[0].payload.index, 0);
      assertTrue(calls[0].payload.x > 5);
      assertTrue(calls[0].payload.x <= 10);
      assertTrue(Math.abs(calls[0].payload.y - 5) < 0.1);
    });
  });

  test('movePoint rounds to xDec and yDec', async () => {
    const calls = [];
    const config = {
      ...roleBase, xDec: 0, yDec: 1, commandRoles: ['movePoint'],
      onCommand: (role, payload) => { calls.push(payload); },
    };
    await withLiveChart(config, (chart) => {
      const m = firstMarker(chart);
      const p = centre(m);
      const q = { x: p.x + 33, y: p.y - 17 };
      fire(m, 'pointerdown', p);
      fire(window, 'pointermove', q);
      fire(window, 'pointerup', q);
      assertEqual(calls[0].x, Math.round(calls[0].x));
      assertEqual(calls[0].y, Math.round(calls[0].y * 10) / 10);
    });
  });

  test('drag rounds to xDragDec, not xDec', async () => {
    const calls = [];
    const config = {
      ...roleBase, xDec: 2, yDec: 2, xDragDec: 0, yDragDec: 0, commandRoles: ['movePoint'],
      onCommand: (role, payload) => { calls.push(payload); },
    };
    await withLiveChart(config, (chart) => {
      const m = firstMarker(chart);
      const p = centre(m);
      const q = { x: p.x + 33, y: p.y - 17 };
      fire(m, 'pointerdown', p);
      fire(window, 'pointermove', q);
      fire(window, 'pointerup', q);
      assertEqual(calls[0].x, Math.round(calls[0].x));
      assertEqual(calls[0].y, Math.round(calls[0].y));
    });
  });

  test('drag falls back to xDec', async () => {
    const calls = [];
    const config = {
      ...roleBase, xDec: 1, yDec: 1, commandRoles: ['movePoint'],
      onCommand: (role, payload) => { calls.push(payload); },
    };
    await withLiveChart(config, (chart) => {
      const m = firstMarker(chart);
      const p = centre(m);
      const q = { x: p.x + 33, y: p.y - 17 };
      fire(m, 'pointerdown', p);
      fire(window, 'pointermove', q);
      fire(window, 'pointerup', q);
      assertEqual(calls[0].x, Math.round(calls[0].x * 10) / 10);
      assertEqual(calls[0].y, Math.round(calls[0].y * 10) / 10);
    });
  });

  test('drag beyond the plot clamps to the axis range', async () => {
    const calls = [];
    const config = {
      ...roleBase, commandRoles: ['movePoint'], onCommand: (role, payload) => { calls.push(payload); },
    };
    await withLiveChart(config, (chart) => {
      const m = firstMarker(chart);
      const p = centre(m);
      const q = { x: p.x + 5000, y: p.y };
      fire(m, 'pointerdown', p);
      fire(window, 'pointermove', q);
      fire(window, 'pointerup', q);
      assertEqual(calls[0].x, 10);
    });
  });

  test('the dragged marker follows the pointer until the command settles', async () => {
    let settle;
    const config = {
      ...roleBase, commandRoles: ['movePoint'],
      onCommand: () => new Promise((resolve) => { settle = resolve; }),
    };
    await withLiveChart(config, async (chart) => {
      const m = firstMarker(chart);
      const p = centre(m);
      const q = { x: p.x + 40, y: p.y };
      fire(m, 'pointerdown', p);
      fire(window, 'pointermove', q);
      assertTrue(centre(firstMarker(chart)).x > p.x + 20);
      fire(window, 'pointerup', q);
      assertTrue(centre(firstMarker(chart)).x > p.x + 20);
      settle();
      await new Promise((r) => setTimeout(r, 0));
      assertTrue(Math.abs(centre(firstMarker(chart)).x - p.x) < 1);
    });
  });

  test('Escape aborts without a command', async () => {
    const calls = [];
    const config = {
      ...roleBase, commandRoles: ['selectPoint', 'movePoint'], onCommand: (role) => { calls.push(role); },
    };
    await withLiveChart(config, (chart) => {
      const m = firstMarker(chart);
      const p = centre(m);
      const q = { x: p.x + 40, y: p.y };
      fire(m, 'pointerdown', p);
      fire(window, 'pointermove', q);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fire(window, 'pointerup', q);
      assertEqual(calls.length, 0);
      assertTrue(Math.abs(centre(firstMarker(chart)).x - p.x) < 1);
    });
  });

  test('without commandRoles a marker pointerdown does nothing', async () => {
    const calls = [];
    const config = { ...roleBase, onCommand: (role) => { calls.push(role); } };
    await withLiveChart(config, (chart) => {
      const m = firstMarker(chart);
      const p = centre(m);
      fire(m, 'pointerdown', p);
      fire(window, 'pointerup', p);
      assertEqual(calls.length, 0);
    });
  });

  test('without commandRoles a mousedown on the plot still starts the base zoom drag', async () => {
    await withLiveChart(roleBase, (chart) => {
      const m = firstMarker(chart);
      const p = centre(m);
      fire(m, 'pointerdown', p);
      m.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: p.x, clientY: p.y }));
      assertTrue(chart._isZoomDragging === true);
      window.dispatchEvent(new MouseEvent('mouseup', { clientX: p.x, clientY: p.y }));
    });
  });
});
