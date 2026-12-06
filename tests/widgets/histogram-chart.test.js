/**
 * D.Mike — Widget histogram-chart: Konfigurationsschlüssel normalCurveColor
 * (editierbar, seit cc964894 schreibt der Diagramm-Editor ihn) und seine Wirkung auf die gezeichnete Normalkurve.
 * Schema checks (DOM-free) run in node: histogram-chart-schema.test.js.
 */
import { suite, test, assertEqual } from '../test-utils.js';
import HistogramChart from '../../js/core/chart/types/histogram.js';

suite('histogram-chart: normalCurveColor', () => {
  test('der Pfad der Normalkurve trägt die konfigurierte Farbe', () => {
    const host = document.createElement('div');
    host.style.width = '900px';
    host.style.height = '480px';
    document.body.appendChild(host);
    const chart = new HistogramChart(host, { data: [1, 2, 2, 3, 3, 3, 4, 4, 5], showNormalCurve: true, normalCurveColor: 'rgb(1, 2, 3)' }, { language: 'de' });
    chart.render();
    // Der Chart löst CSS-Variablen beim Zeichnen auf; ein Literal bleibt unverändert.
    const curves = [...chart._svg.querySelectorAll('polyline')].filter((p) => p.getAttribute('stroke') === 'rgb(1, 2, 3)');
    assertEqual(curves.length, 1);
    chart.destroy();
    host.remove();
  });
});
