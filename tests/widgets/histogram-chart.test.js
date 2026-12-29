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

suite('histogram-chart: densityCurves', () => {
  const BINS = [{ x0: 0, x1: 1, count: 4 }, { x0: 1, x1: 2, count: 6 }];
  const mount = (config) => {
    const host = document.createElement('div');
    host.style.width = '900px';
    host.style.height = '480px';
    document.body.appendChild(host);
    const chart = new HistogramChart(host, config, { language: 'de' });
    chart.render();
    return { chart, done: () => { chart.destroy(); host.remove(); } };
  };
  const curvePoints = (peak) => Array.from({ length: 50 }, (_, i) => [i / 24.5, i === 25 ? peak : 0.1]);

  test('density curve renders a polyline', () => {
    const m = mount({ bins: BINS, densityCurves: [{ points: curvePoints(0.5), color: 'rgb(4, 5, 6)' }] });
    const curves = [...m.chart._svg.querySelectorAll('.chart-histogram__density-curve')];
    assertEqual(curves.length, 1);
    assertEqual(curves[0].getAttribute('points').trim().split(/\s+/).length, 50);
    assertEqual(curves[0].getAttribute('stroke'), 'rgb(4, 5, 6)');
    m.done();
  });

  test('density curve raises the y-range', () => {
    // Tallest bin density 0.6; the curve peaks at 1.8.
    const m = mount({ bins: BINS, densityCurves: [{ points: curvePoints(1.8) }] });
    assertEqual(m.chart._getDataExtent().yMax >= 1.8, true);
    m.done();
  });

  test('a curve with clipAboveBars leaves the bars readable: at most half as high again as the tallest', () => {
    const at = (peak) => {
      const m = mount({ bins: BINS, densityCurves: [{ points: curvePoints(peak), clipAboveBars: true }] });
      const { yMax } = m.chart._getDataExtent();
      m.done();
      return yMax;
    };
    assertEqual(Math.abs(at(130) - 0.9) < 1e-12, true);
    assertEqual(Math.abs(at(0.7) - 0.7) < 1e-12, true);
  });

  test('no densityCurves renders as before', () => {
    const m = mount({ bins: BINS });
    assertEqual(m.chart._svg.querySelectorAll('.chart-histogram__density-curve').length, 0);
    assertEqual(Math.abs(m.chart._getDataExtent().yMax - 0.6) < 1e-12, true);
    m.done();
  });
});
