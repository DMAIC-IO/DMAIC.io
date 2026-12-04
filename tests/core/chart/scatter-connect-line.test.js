/**
 * D.Mike — Scatter chart type — connecting line per series in the editor
 *
 * With `editConnectLine` the style picker of each series (opened by its swatch)
 * holds a "connecting line" section (show, line style); its colour is a colour
 * target of the same picker (`data-cp-target="connectLine"`), no nested
 * picker. Without the switch nothing changes.
 */

import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import ScatterChart from '../../../js/core/chart/types/scatter.js';
import de from '../../../i18n/de.json' with { type: 'json' };

/** Minimal i18n over the real German texts (returns the key when missing). */
const i18n = {
  t(key) {
    const val = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), de);
    return typeof val === 'string' ? val : key;
  },
};

/** Mount a scatter chart with two series and an open editor. */
function mount(extra = {}) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '300px';
  document.body.appendChild(host);
  let notified = 0;
  const cfg = {
    series: [
      { name: 'A', x: [1, 2, 3], y: [3, 4, 5], color: 'rgba(10, 20, 30, 1)' },
      { name: 'B', x: [1, 2, 3], y: [5, 4, 3] },
    ],
    xMin: 0, xMax: 10, yMin: 0, yMax: 10,
    onEditorChange: () => { notified++; },
    ...extra,
  };
  const chart = new ScatterChart(host, cfg, { language: 'de', i18n });
  chart.render();
  chart._editorOpen = true;
  chart._buildEditor();
  return { host, chart, inner: chart._editorInner, notified: () => notified };
}

const popups = () => document.querySelectorAll('.dmike-chart-ed-cp-popup').length;

/** Open the style picker of series `i` via its swatch; returns its popup. */
function openStyle(m, i = 0) {
  m.inner.querySelectorAll('.dmike-chart-ed-series-header .dmike-chart-ed-color-swatch')[i]
    .dispatchEvent(new MouseEvent('click', { bubbles: true }));
  const all = document.querySelectorAll('.dmike-chart-ed-cp-popup');
  return all[all.length - 1];
}

/** Connecting-line section in the style picker of series `i`. */
const section = (m, i = 0) => openStyle(m, i).querySelector('[data-ed="connectLine"]');

function done(m) {
  m.chart.destroy();
  m.host.remove();
}

suite('Scatter type — connecting line editor', () => {
  test('without editConnectLine the style picker has no connecting-line section', () => {
    const m = mount();
    assertEqual(section(m), null);
    assertEqual(document.querySelector('[data-cp-target="connectLine"]'), null);
    assertEqual(m.inner.querySelectorAll('[data-ed="connectLine"]').length, 0);
    done(m);
  });

  test('with editConnectLine the style picker of each series holds the section', () => {
    const m = mount({ editConnectLine: true });
    assertEqual(m.inner.querySelectorAll('[data-ed="connectLine"]').length, 0);
    for (const i of [0, 1]) {
      const sec = section(m, i);
      assertTrue(sec.parentElement.matches('[data-cp-content]'), 'in the picker content');
      assertTrue(sec.classList.contains('dmike-chart-ed-series-detail') && sec.classList.contains('open'));
      assertEqual(sec.querySelector('.dmike-chart-ed-subsection-title').textContent, 'Verbindungslinie');
      assertEqual(popups(), 1);
    }
    // Order: show, line style, width; no colour row of its own
    const rows = [...section(m).children].slice(1);
    assertEqual(rows.length, 3);
    assertTrue(rows[0].querySelector('input[type="checkbox"]') !== null, 'show first');
    assertTrue(rows[1].querySelector('select') !== null, 'line style second');
    assertEqual(rows[1].querySelector('label').textContent, 'Linienart');
    assertEqual(rows[2].querySelector('label').textContent, 'Dicke');
    const slider = rows[2].querySelector('input[type="range"]');
    assertDeepEqual([slider.min, slider.max, slider.step], ['0.5', '8', '0.5']);
    assertEqual(section(m).previousElementSibling, null, 'above symbol, size and border');
    assertEqual(section(m).querySelector('.dmike-chart-ed-color-swatch'), null);
    done(m);
  });

  test('ticking show writes connectLine, notifies once and draws a polyline', () => {
    const m = mount({ editConnectLine: true });
    const box = section(m).querySelector('input[type="checkbox"]');
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    assertEqual(m.chart.config.series[0].connectLine.show, true);
    assertEqual(m.notified(), 1);
    assertEqual(m.host.querySelectorAll('svg polyline').length, 1);
    done(m);
  });

  test('line style dashdot writes the dash and draws a dashed polyline', () => {
    const m = mount({ editConnectLine: true });
    const sec = section(m);
    const box = sec.querySelector('input[type="checkbox"]');
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    const sel = sec.querySelector('select');
    sel.value = 'dashdot';
    sel.dispatchEvent(new Event('change'));
    assertEqual(m.chart.config.series[0].connectLine.dash, 'dashdot');
    const line = m.host.querySelector('svg polyline');
    assertTrue(line.hasAttribute('stroke-dasharray'), 'dashed');
    done(m);
  });

  test('the width slider writes the width and switches the line on', () => {
    const m = mount({ editConnectLine: true });
    const sec = section(m);
    const slider = sec.querySelector('input[type="range"]');
    assertEqual(slider.value, '2');
    slider.value = '4.5';
    slider.dispatchEvent(new Event('input'));
    assertDeepEqual(m.chart.config.series[0].connectLine, { show: true, dash: 'solid', width: 4.5 });
    assertEqual(sec.querySelector('input[type="checkbox"]').checked, true);
    assertEqual(m.host.querySelector('svg polyline').getAttribute('stroke-width'), '4.5');
    done(m);
  });

  test('choosing a line style switches the line on', () => {
    const m = mount({ editConnectLine: true });
    const sec = section(m);
    const sel = sec.querySelector('select');
    sel.value = 'dot';
    sel.dispatchEvent(new Event('change'));
    assertEqual(m.chart.config.series[0].connectLine.show, true);
    assertEqual(sec.querySelector('input[type="checkbox"]').checked, true);
    assertEqual(m.host.querySelectorAll('svg polyline').length, 1);
    done(m);
  });

  test('a stored line without a width keeps its drawn width when the style changes', () => {
    const m = mount({ editConnectLine: true });
    m.chart.config.series[0].connectLine = { show: true };
    const sec = section(m);
    assertEqual(sec.querySelector('input[type="range"]').value, '1.5');
    const sel = sec.querySelector('select');
    sel.value = 'dash';
    sel.dispatchEvent(new Event('change'));
    assertEqual(m.chart.config.series[0].connectLine.width, 1.5);
    done(m);
  });

  test('line style options carry translated texts', () => {
    const m = mount({ editConnectLine: true });
    const opts = [...section(m).querySelectorAll('select option')];
    assertDeepEqual(opts.map((o) => o.value), ['solid', 'dash', 'dot', 'dashdot', 'longdash']);
    assertDeepEqual(opts.map((o) => o.textContent),
      ['Durchgezogen', 'Gestrichelt', 'Gepunktet', 'Strich-Punkt', 'Lang gestrichelt']);
    done(m);
  });

  test('the connecting-line colour is a target of the style picker', () => {
    const m = mount({ editConnectLine: true });
    const popup = openStyle(m);
    const btn = popup.querySelector('[data-cp-target="connectLine"]');
    assertTrue(!!btn, 'target button');
    assertEqual(btn.textContent, 'Verbindungslinie');
    assertEqual(btn.getAttribute('aria-pressed'), 'false');
    assertEqual(popup.querySelector('[data-cp-target="main"]').getAttribute('aria-pressed'), 'true');
    done(m);
  });

  test('series colour set in the main target: the line follows, no own colour stored', () => {
    const m = mount({ editConnectLine: true });
    const popup = openStyle(m);
    const box = popup.querySelector('[data-ed="connectLine"] input[type="checkbox"]');
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    const hex = popup.querySelector('.dmike-chart-ed-cp-hex-input');
    hex.value = 'ff0000';
    hex.dispatchEvent(new Event('input'));
    const color = m.chart.config.series[0].color;
    assertEqual(m.host.querySelector('svg polyline').getAttribute('stroke'), color);
    assertTrue(!('color' in m.chart.config.series[0].connectLine), 'no connectLine.color');
    assertTrue(color.includes('255'), `new colour applied (${color})`);
    // The line target's dot (no own colour) shows the new series colour too.
    const probe = document.createElement('div');
    probe.style.background = color;
    const dot = popup.querySelector('[data-cp-target="connectLine"] .dmike-chart-ed-cp-target-dot');
    assertEqual(dot.style.background, probe.style.background);
    done(m);
  });

  test('a colour chosen with the line target is stored on connectLine, not on the series', () => {
    const m = mount({ editConnectLine: true });
    const popup = openStyle(m);
    const before = m.chart.config.series[0].color;
    popup.querySelector('[data-cp-target="connectLine"]').click();
    assertEqual(popups(), 1);
    const hex = popup.querySelector('.dmike-chart-ed-cp-hex-input');
    hex.value = '00ff00';
    hex.dispatchEvent(new Event('input'));
    const cl = m.chart.config.series[0].connectLine;
    assertTrue(typeof cl.color === 'string' && cl.color.includes('255'), 'colour stored');
    assertEqual(cl.show, false);
    assertEqual(m.chart.config.series[0].color, before);
    done(m);
    assertEqual(popups(), 0);
  });

  test('open style picker on the line target, destroy the chart: popup gone, input writes nothing', () => {
    const m = mount({ editConnectLine: true });
    const popup = openStyle(m);
    popup.querySelector('[data-cp-target="connectLine"]').click();
    const hex = popup.querySelector('.dmike-chart-ed-cp-hex-input');
    m.chart.destroy();
    assertEqual(popups(), 0);
    hex.value = '00ff00';
    hex.dispatchEvent(new Event('input'));
    assertEqual(m.chart.config.series[0].connectLine, undefined);
    m.host.remove();
  });

  test('open style picker on the line target, rebuild the editor: popup gone, input writes nothing', () => {
    const m = mount({ editConnectLine: true });
    const popup = openStyle(m);
    popup.querySelector('[data-cp-target="connectLine"]').click();
    const hex = popup.querySelector('.dmike-chart-ed-cp-hex-input');
    m.chart._buildEditor();
    assertEqual(popups(), 0);
    hex.value = '00ff00';
    hex.dispatchEvent(new Event('input'));
    assertEqual(m.chart.config.series[0].connectLine, undefined);
    done(m);
  });
});
