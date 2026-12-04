/**
 * D.Mike — Control-chart type — `data-ref` auf Mittel- und Eingriffsgrenzen
 *
 * CL, UCL und LCL müssen von außen flach ansprechbar und damit eindeutig
 * annotierbar sein. Gezeichnet werden sie je nach Konfiguration als `<line>` (konstante
 * Grenze) oder als `<path>` (variable Grenze bei wechselnder Stichprobengröße);
 * beide Varianten tragen darum dieselbe Konvention wie die Referenzlinien in
 * `chart-base.js`: `data-ref="line"` plus `data-ref-label`.
 */

import { suite, test, assertEqual, assertTrue } from '../../test-utils.js';
import ControlChartType from '../../../js/core/chart/types/control-chart.js';

function mount(cfg) {
  const host = document.createElement('div');
  host.style.width = '800px';
  host.style.height = '340px';
  document.body.appendChild(host);
  const chart = new ControlChartType(host, cfg, { language: 'de' });
  chart.render();
  return { host, chart, svg: host.querySelector('svg') };
}

function refs(svg, label) {
  return Array.from(svg.querySelectorAll(`[data-ref="line"][data-ref-label="${label}"]`));
}

const VALUES = [10, 11, 9, 10.5, 10.2, 9.8, 10.1, 10.4];

suite('Control-chart type — konstante Grenzen', () => {
  test('CL, UCL und LCL sind je als <line> adressierbar', () => {
    const { chart, svg } = mount({
      values: VALUES, cl: 10, ucl: 12, lcl: 8, sigma: 0.667,
    });
    for (const label of ['CL', 'UCL', 'LCL']) {
      const found = refs(svg, label);
      assertEqual(found.length, 1, `${label} genau einmal`);
      assertEqual(found[0].tagName.toLowerCase(), 'line', `${label} ist <line>`);
    }
    chart.destroy();
  });

  test('Spezifikationsgrenzen tragen USL/LSL als Label', () => {
    const { chart, svg } = mount({
      values: VALUES, cl: 10, ucl: 12, lcl: 8, sigma: 0.667, usl: 13, lsl: 7,
    });
    assertEqual(refs(svg, 'USL').length, 1, 'USL');
    assertEqual(refs(svg, 'LSL').length, 1, 'LSL');
    chart.destroy();
  });
});

suite('Control-chart type — variable Grenzen', () => {
  test('gestufte UCL/LCL sind als <path> adressierbar', () => {
    const { chart, svg } = mount({
      values: VALUES,
      cl: 10,
      ucl: VALUES.map((_, i) => 12 + (i % 2) * 0.3),
      lcl: VALUES.map((_, i) => 8 - (i % 2) * 0.3),
      sigma: 0.667,
    });
    for (const label of ['UCL', 'LCL']) {
      const found = refs(svg, label);
      assertEqual(found.length, 1, `${label} genau einmal`);
      assertEqual(found[0].tagName.toLowerCase(), 'path', `${label} ist <path>`);
      assertTrue(Boolean(found[0].getAttribute('d')), `${label} hat eine Pfadgeometrie`);
    }
    // Die konstante Mittellinie bleibt daneben eine <line>.
    assertEqual(refs(svg, 'CL')[0].tagName.toLowerCase(), 'line', 'CL ist <line>');
    chart.destroy();
  });
});

suite('Control-chart type — xOffset', () => {
  test('ohne xOffset beginnt die Achse bei Stichprobe 1', () => {
    const { chart } = mount({ values: VALUES, cl: 10, ucl: 12, lcl: 8, sigma: 0.667 });
    const ext = chart._getDataExtent();
    assertEqual(ext.xMin, 0.5);
    assertEqual(ext.xMax, VALUES.length + 0.5);
    chart.destroy();
  });

  test('xOffset verschiebt Achse und Tooltip auf die echten Stichprobennummern', () => {
    const { chart } = mount({ values: VALUES, cl: 10, ucl: 12, lcl: 8, sigma: 0.667, xOffset: 20 });
    const ext = chart._getDataExtent();
    assertEqual(ext.xMin, 20.5);
    assertEqual(ext.xMax, 20 + VALUES.length + 0.5);
    const [hit] = chart._findNearby(21, VALUES[0], 1);
    assertEqual(hit.px, chart._xScale(21), 'erster Punkt sitzt bei x = 21');
    assertEqual(hit.node.querySelector('strong').textContent, '#21');
    chart.destroy();
  });
});

suite('Control-chart type — Lücken (null) in values', () => {
  /** Stützpunkte der Datenlinie (einziger Pfad mit Strichstärke 1.8). */
  function linePoints(svg) {
    const paths = Array.from(svg.querySelectorAll('path[stroke-width="1.8"]'));
    assertEqual(paths.length, 1, 'genau eine Datenlinie, ohne Unterbrechung');
    const d = paths[0].getAttribute('d');
    assertEqual((d.match(/M/g) || []).length, 1, 'ein Teilpfad');
    return Array.from(d.matchAll(/[ML]([-\d.e]+),([-\d.e]+)/g), (m) => [Number(m[1]), Number(m[2])]);
  }

  const CASES = [
    ['Lücke an Index 0 (MR-Form)', [null, 2, 1, 3, 2]],
    ['Lücke in der Mitte (t-Karte)', [4, 5, null, 6, 5]],
  ];
  for (const [name, values] of CASES) {
    test(name, () => {
      const { chart, svg } = mount({ values, cl: 4, ucl: 8, lcl: 0, sigma: 1.3 });
      const nums = values.filter((v) => v !== null);
      const pts = Array.from(svg.querySelectorAll('circle[r="3"]'));
      assertEqual(pts.length, nums.length, 'ein Datenpunkt je Zahl');
      const line = linePoints(svg);
      assertEqual(line.length, nums.length, 'ein Stützpunkt je Zahl');
      // x-Lage am Index: Abstand zum Vorgänger in Stichproben-Schritten.
      const idx = values.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0);
      const step = (line[line.length - 1][0] - line[0][0]) / (idx[idx.length - 1] - idx[0]);
      for (let k = 0; k < line.length; k++) {
        const want = line[0][0] + (idx[k] - idx[0]) * step;
        assertTrue(Math.abs(line[k][0] - want) < 1e-6, `Stützpunkt ${k} bei Stichprobe ${idx[k] + 1}`);
        assertTrue(Math.abs(Number(pts[k].getAttribute('cx')) - line[k][0]) < 1e-6, `Punkt ${k} auf der Linie`);
      }
      const ext = chart._getDataExtent();
      assertEqual(ext.xMax, values.length + 0.5, 'x-Achse über alle Plätze');
      assertTrue(Number.isFinite(ext.yMin) && Number.isFinite(ext.yMax), 'y-Bereich ohne null endlich');
      const gap = values.indexOf(null);
      assertEqual(chart._findNearby(gap + 1, 0, 1000).every((hit) => hit.px !== chart._xScale(gap + 1)), true, 'kein Tooltip-Ziel für die Lücke');
      assertEqual(chart._findNearby(gap + 1, 0, 0.1).length, 0, 'an der Lücke nichts in der Nähe');
      for (const el of svg.querySelectorAll('*')) {
        for (const a of el.attributes) assertTrue(!/NaN/.test(a.value), `kein NaN in ${el.tagName}@${a.name}`);
      }
      chart.destroy();
    });
  }
});

suite('Control-chart type — tooltip', () => {
  const CFG = { values: VALUES, cl: 10, ucl: 12, lcl: 8, sigma: 0.667, violationIndices: [7] };

  /** Move the pointer onto point `i`; returns the tooltip element. */
  function hover(chart, i) {
    const r = chart._svgWrap.getBoundingClientRect();
    chart._svgWrap.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true, clientX: r.left + chart._xScale(i + 1), clientY: r.top + chart._yScale(VALUES[i]),
    }));
    return chart._tooltip;
  }

  test('the rule hint comes from i18n', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const i18n = { t: (k) => (k === 'chart.nelsonRule' ? 'Nelson-Regel' : k) };
    const chart = new ControlChartType(host, CFG, { language: 'de', i18n });
    chart.render();
    const [hit] = chart._findNearby(8, VALUES[7], 1);
    assertTrue(hit.node.textContent.endsWith('⚑ Nelson-Regel'), hit.node.textContent);
    chart.destroy();
    host.remove();
  });

  test('an update hides the tooltip', () => {
    const { host, chart } = mount(CFG);
    const tip = hover(chart, 2);
    assertTrue(tip.classList.contains('visible'), 'shown on hover');
    chart.update({ values: VALUES.map((v) => v + 1) });
    assertEqual(tip.classList.contains('visible'), false);
    chart.destroy();
    host.remove();
  });

  test('the tooltip stays inside the chart at the right, upper and lower edge', () => {
    const { host, chart } = mount({ ...CFG, values: VALUES.map((v, i) => (i === 7 ? 8 : v)) });
    const tip = hover(chart, 7);
    const wrap = chart._svgWrap;
    const inside = (what) => {
      const t = tip.getBoundingClientRect();
      const w = wrap.getBoundingClientRect();
      assertTrue(t.left >= w.left && t.right <= w.right && t.top >= w.top && t.bottom <= w.bottom,
        `${what}: ${JSON.stringify([t, w])}`);
    };
    inside('last point');
    for (const [x, y] of [[799, 1], [799, 339], [1, 339]]) {
      chart._placeTooltip(x, y);
      inside(`${x}/${y}`);
    }
    chart.destroy();
    host.remove();
  });
});

suite('Control-chart type — value axis of quantities that cannot be negative', () => {
  const yTicks = (cfg) => {
    const { host, chart } = mount(cfg);
    const out = { ticks: chart._yTick.ticks, min: chart._yDomain.min, zeroY: chart._yScale(0), bottom: chart._plotArea.y + chart._plotArea.h };
    chart.destroy();
    host.remove();
    return out;
  };
  const P = { values: [0.05, 0, 0.08, 0.02], cl: 0.04, ucl: 0.12, lcl: 0, sigma: 0.027 };

  test('p chart: no negative tick, a point at 0 is still drawn in full', () => {
    const y = yTicks(P);
    assertEqual(y.ticks[0], 0);
    assertTrue(y.bottom - y.zeroY >= 6, `zero line ${y.bottom - y.zeroY} px above the frame`);
  });

  test('variable limits count as well', () => {
    const y = yTicks({ ...P, ucl: [0.12, 0.1, 0.12, 0.1], lcl: [0, 0, 0, 0], sigma: [0.027, 0.02, 0.027, 0.02] });
    assertEqual(y.ticks[0], 0);
  });

  test('a negative limit or value keeps the negative part of the axis', () => {
    assertTrue(yTicks({ ...P, lcl: -0.04 }).ticks[0] < 0);
    assertTrue(yTicks({ ...P, values: [0.05, -0.05, 0.08] }).ticks[0] < 0);
  });

  test('an axis range set in the editor wins', () => {
    assertEqual(yTicks({ ...P, axisRange: { yMin: -0.2 } }).min, -0.2);
  });
});

suite('Control-chart type — sample axis and hover distance', () => {
  const many = Array.from({ length: 50 }, (_, i) => 1000 + (i % 7) * 40);
  const CFG = { values: many, cl: 1120, ucl: 1400, lcl: 840, sigma: 93 };

  test('the sample axis starts at the first sample', () => {
    for (const xOffset of [0, 80]) {
      const { host, chart } = mount({ ...CFG, xOffset });
      const first = xOffset + 1;
      const room = chart._xScale(first) - chart._plotArea.x;
      assertTrue(chart._xTick.ticks[0] >= first, `first tick ${chart._xTick.ticks[0]}`);
      assertTrue(room >= 10 - 1e-6 && room < 20, `${room} px left of sample ${first}`);
      chart.destroy();
      host.remove();
    }
  });

  test('the sample axis ends at the last sample, with room for the zone letters', () => {
    for (const [xOffset, showZones, px] of /** @type {[number, boolean, number][]} */ ([[0, true, 24], [80, true, 24], [0, false, 10]])) {
      const { host, chart } = mount({ ...CFG, xOffset, showZones });
      const last = xOffset + many.length;
      const room = chart._plotArea.x + chart._plotArea.w - chart._xScale(last);
      assertTrue(chart._xTick.ticks.at(-1) <= last, `last tick ${chart._xTick.ticks.at(-1)}`);
      assertTrue(room >= px - 0.5 && room < px + 8, `${room} px right of sample ${last}`);
      chart.destroy();
      host.remove();
    }
  });

  test('a reference line or area after the last sample or an own range keeps the right end', () => {
    for (const extra of [
      { refLines: [{ dir: 'v', value: 65, label: 'x' }] },
      { refAreas: [{ dir: 'x', min: 40, max: 65, label: 'x' }] },
      { axisRange: { xMax: 65 } },
    ]) {
      const { host, chart } = mount({ ...CFG, ...extra });
      assertTrue(chart._xDomain.max >= 65, `${chart._xDomain.max}`);
      chart.destroy();
      host.remove();
    }
  });

  test('a reference line before the first sample or an own range keeps the axis', () => {
    for (const extra of [{ refLines: [{ dir: 'v', value: -5, label: 'x' }] }, { axisRange: { xMin: -5 } }]) {
      const { host, chart } = mount({ ...CFG, ...extra });
      assertTrue(chart._xDomain.min <= -5, `${chart._xDomain.min}`);
      chart.destroy();
      host.remove();
    }
  });

  test('the tooltip depends on the distance in pixels; the ring sits on the point', () => {
    const { host, chart } = mount(CFG);
    const x = chart._xScale(7);
    const y = chart._yScale(many[6]);
    const [hit] = chart._findNearby(chart._xScaleInv(x + 3), chart._yScaleInv(y - 15), 12);
    assertEqual(hit?.node.querySelector('strong').textContent, '#7');
    assertTrue(Math.abs(hit.px - x) < 1e-6 && Math.abs(hit.py - y) < 1e-6, 'pixel coordinates');
    assertEqual(chart._findNearby(10, chart._yScaleInv(chart._plotArea.y + 1), 12).length, 0, 'far above all points');
    chart.destroy();
    host.remove();
  });
});
