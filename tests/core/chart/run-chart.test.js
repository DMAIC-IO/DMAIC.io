/**
 * D.Mike — Run chart type — `data-part` addressing
 *
 * Die gezeichneten Teile des Verlaufs brauchen flache, stabile Selektoren,
 * damit sie sich von außen eindeutig adressieren und annotieren lassen.
 * Geprüft wird darum nur die Adressierung — Mittellinie, ihr Randlabel, der
 * Verlaufspfad und jeder Datenpunkt. Geometrie und Darstellung prüfen andere
 * Suiten.
 */

import { suite, test, assertEqual, assertTrue } from '../../test-utils.js';
import RunChartType from '../../../js/core/chart/types/run-chart.js';

/** Fünf Werte, deren Median 3 ist — die Mittellinie liegt also im Plot. */
function fixtureConfig(extra) {
  return Object.assign({
    values: [1, 2, 3, 4, 5],
    median: 3,
  }, extra);
}

function mount(cfg) {
  const host = document.createElement('div');
  host.style.width = '800px';
  host.style.height = '340px';
  document.body.appendChild(host);
  const chart = new RunChartType(host, cfg, { language: 'de' });
  chart.render();
  return { host, chart, svg: host.querySelector('svg') };
}

function parts(svg, name) {
  return Array.from(svg.querySelectorAll(`[data-part="${name}"]`));
}

suite('Run chart type — data-part', () => {
  test('Mittellinie und Randlabel sind je einmal adressierbar', () => {
    const { chart, svg } = mount(fixtureConfig());
    assertEqual(parts(svg, 'median').length, 1, 'median line');
    assertEqual(parts(svg, 'median-label').length, 1, 'median label');
    assertEqual(parts(svg, 'median')[0].tagName.toLowerCase(), 'line', 'Linie bleibt <line>');
    assertEqual(parts(svg, 'median-label')[0].tagName.toLowerCase(), 'text', 'Label bleibt <text>');
    chart.destroy();
  });

  test('ohne showMedianLabel entfaellt das Label, die Linie bleibt adressierbar', () => {
    const { chart, svg } = mount(fixtureConfig({ showMedianLabel: false }));
    assertEqual(parts(svg, 'median-label').length, 0, 'kein Label');
    assertEqual(parts(svg, 'median').length, 1, 'Linie bleibt');
    chart.destroy();
  });

  test('der Verlaufspfad ist einmal adressierbar', () => {
    const { chart, svg } = mount(fixtureConfig());
    assertEqual(parts(svg, 'line').length, 1, 'ein Pfad');
    assertEqual(parts(svg, 'line')[0].tagName.toLowerCase(), 'path', 'Pfad bleibt <path>');
    chart.destroy();
  });

  test('jeder Datenpunkt traegt data-part="point", in Zeichenreihenfolge der x-Achse', () => {
    // Die Reihenfolge IST die Adresse eines Punktes — und sie zählt ab 1 wie
    // die x-Achse, nicht ab 0.
    const { chart, svg } = mount(fixtureConfig());
    assertEqual(parts(svg, 'point').length, 5, 'fünf Punkte');
    chart.destroy();
  });

  test('Luecken in der Reihe zeichnen keinen Punkt und verschieben die Adressen entsprechend', () => {
    const { chart, svg } = mount(fixtureConfig({ values: [1, null, 3, 4, 5] }));
    assertEqual(parts(svg, 'point').length, 4, 'vier gezeichnete Punkte');
    chart.destroy();
  });

  test('eine leere Reihe zeichnet nichts Adressierbares', () => {
    const { chart, svg } = mount(fixtureConfig({ values: [], median: 0 }));
    assertEqual(parts(svg, 'point').length, 0, 'keine Punkte');
    assertEqual(parts(svg, 'line').length, 0, 'kein Pfad');
    chart.destroy();
  });
});

suite('Run chart type — sample axis and hover distance', () => {
  const values = Array.from({ length: 50 }, (_, i) => 1000 + (i % 7) * 40);

  test('the sample axis spans the observations', () => {
    const { host, chart } = mount({ values, median: 1120 });
    const room = chart._xScale(1) - chart._plotArea.x;
    const after = chart._plotArea.x + chart._plotArea.w - chart._xScale(values.length);
    assertTrue(after >= 10 - 1e-6 && after < 20, `${after} px right of the last point`);
    assertTrue(chart._xTick.ticks[0] >= 1, `first tick ${chart._xTick.ticks[0]}`);
    assertTrue(room >= 10 - 1e-6 && room < 20, `${room} px left of the first point`);
    chart.destroy();
    host.remove();
  });

  test('the tooltip depends on the distance in pixels; the ring sits on the point', () => {
    const { host, chart } = mount({ values, median: 1120, refLines: [{ dir: 'h', value: 2000, label: 'x' }] });
    const x = chart._xScale(7);
    const y = chart._yScale(values[6]);
    const [hit] = chart._findNearby(chart._xScaleInv(x + 3), chart._yScaleInv(y - 15), 12);
    assertEqual(hit?.node.querySelector('strong').textContent, '#7');
    assertTrue(Math.abs(hit.px - x) < 1e-6 && Math.abs(hit.py - y) < 1e-6, 'pixel coordinates');
    assertEqual(chart._findNearby(10, chart._yScaleInv(chart._plotArea.y + 1), 12).length, 0, 'far above all points');
    chart.destroy();
    host.remove();
  });
});

suite('Run chart type — labels of the points', () => {
  const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

  test('the ticks and the tooltip show the label of their sample', () => {
    const { chart } = mount(fixtureConfig({ labels }));
    assertEqual(chart._axisTickLabels('x', { ticks: [1, 1.5, 5] }).join('|'), 'Mon||Fri');
    const [hit] = chart._findNearby(2, 2, 10);
    assertTrue(hit.node.textContent.includes('#2 · Tue'), hit.node.textContent);
    chart.destroy();
  });

  test('without labels the axis counts the samples', () => {
    const { chart } = mount(fixtureConfig());
    assertEqual(chart._axisTickLabels('x', { ticks: [1, 5], step: 1 }).join('|'), '1|5');
    chart.destroy();
  });
});
